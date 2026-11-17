import { validateLanguagePackBuild, type LanguagePackBuild } from "../../../packages/shared/src/languagePackContract.ts";
import { LanguageReleaseError, type SavedLanguageDraft, type ReleaseCatalog } from "./producer.ts";
import type { LanguageReleaseRepository, LanguageReleaseTransaction } from "./service.ts";

export type LanguageSqlConnection = {
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
  release(discard: boolean): Promise<void> | void;
};
export type LanguageSqlPool = { acquire(): Promise<LanguageSqlConnection> };
export type VerifiedLanguageActor = { subject: string; role: "authenticated"; expiresAt: number; aal?: "aal1" | "aal2" };
type Dependencies = { pool: LanguageSqlPool;
  // This MUST verify the actual Auth session. Never populate it from request JSON or decoded-only JWTs.
  authenticate(): Promise<VerifiedLanguageActor>;
  sha256(value: string | Uint8Array): Promise<string> };
type StoredSource = { saved: SavedLanguageDraft; catalog: ReleaseCatalog };
const uuid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.exec(v)?.[0] === v;
const hash = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.exec(v)?.[0] === v;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function fail(code: ConstructorParameters<typeof LanguageReleaseError>[0]): never { throw new LanguageReleaseError(code); }

export function createPostgresLanguageRepository(buildInput: LanguagePackBuild, dependencies: Dependencies) {
  const build = validateLanguagePackBuild(clone(buildInput));
  async function transaction<T>(scope: string, run: (client: LanguageSqlConnection, actor: VerifiedLanguageActor) => Promise<T>) {
    if (scope !== build.scope) fail("INVALID_REQUEST");
    let actor: VerifiedLanguageActor;
    try { actor = clone(await dependencies.authenticate()); } catch { return fail("RELEASE_UNAVAILABLE"); }
    if (!actor || !uuid(actor.subject) || actor.role !== "authenticated" || !Number.isFinite(actor.expiresAt) ||
      actor.expiresAt * 1000 <= Date.now() || actor.aal !== undefined && !["aal1", "aal2"].includes(actor.aal)) fail("RELEASE_UNAVAILABLE");
    let client: LanguageSqlConnection;
    try { client = await dependencies.pool.acquire(); } catch { return fail("RELEASE_UNAVAILABLE"); }
    let began = false, committing = false, discard = false;
    try {
      await client.query("begin isolation level read committed"); began = true;
      await client.query("set local statement_timeout='10s'");
      await client.query("set local lock_timeout='3s'");
      await client.query("set local idle_in_transaction_session_timeout='15s'");
      const role = await client.query<{ role: string }>("select current_user as role");
      if (role.rows[0]?.role !== "language_release_executor") fail("RELEASE_UNAVAILABLE");
      await client.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({
        sub: actor.subject, role: actor.role, exp: actor.expiresAt, ...(actor.aal ? { aal: actor.aal } : {}) })]);
      await client.query("select set_config('kurdlove.language_release_scope',$1,true)", [build.scope]);
      const result = await run(client, actor);
      if (actor.expiresAt * 1000 <= Date.now()) fail("RELEASE_UNAVAILABLE");
      committing = true;
      await client.query("commit");
      return result;
    } catch (error) {
      discard = !began || committing;
      try { if (began) await client.query("rollback"); } catch { discard = true; }
      // Never retry uncertain commits. The exact request receipt is the reconciliation mechanism.
      if (error instanceof LanguageReleaseError) throw error;
      throw new LanguageReleaseError("RELEASE_UNAVAILABLE");
    } finally {
      try { await client.release(discard); } catch { fail("RELEASE_UNAVAILABLE"); }
    }
  }
  function ports(client: LanguageSqlConnection, actor: VerifiedLanguageActor) {
    let authorized = false;
    let source: StoredSource | undefined;
    const guard = () => { if (!authorized) fail("RELEASE_UNAVAILABLE"); };
    const loadSource = async (draftId: string, revision: number) => {
      guard();
      const result = await client.query<{ value: StoredSource }>(
        "select language_release_private.lock_source($1,$2::uuid,$3::bigint) value", [build.scope, draftId, revision]);
      source = result.rows[0]?.value;
      if (!source) fail("APPROVAL_REQUIRED");
      return clone(source.saved);
    };
    const tx: LanguageReleaseTransaction = {
      async authorize() {
        if (actor.expiresAt * 1000 <= Date.now()) fail("RELEASE_UNAVAILABLE");
        const result = await client.query<{ build: LanguagePackBuild }>(
          "select language_release_private.lock_scope($1) build", [build.scope]);
        const stored = result.rows[0]?.build;
        if (!stored || Object.keys(stored).length !== Object.keys(build).length ||
          (Object.keys(build) as Array<keyof LanguagePackBuild>).some(key => JSON.stringify(stored[key]) !== JSON.stringify(build[key]))) fail("STALE_SOURCE");
        authorized = true;
        return { actorId: actor.subject };
      },
      async readRelease() {
        guard();
        const result = await client.query<{ value: Awaited<ReturnType<LanguageReleaseTransaction["readRelease"]>> }>(
          "select value from language_release_private.heads where scope=$1 for update", [build.scope]);
        if (!result.rows[0]) fail("INVALID_RELEASE");
        return result.rows[0].value;
      },
      async readReceipt(actorId, requestId) {
        guard(); if (actorId !== actor.subject) fail("INVALID_REQUEST");
        return (await client.query<{ receipt: Awaited<ReturnType<LanguageReleaseTransaction["readReceipt"]>> }>(
          "select receipt from language_release_private.receipts where scope=$1 and actor_id=$2 and request_id=$3",
          [build.scope, actorId, requestId])).rows[0]?.receipt ?? null;
      },
      async readArtifact(sha256) {
        guard(); return (await client.query<{ artifact: Awaited<ReturnType<LanguageReleaseTransaction["readArtifact"]>> }>(
          "select artifact from language_release_private.artifacts where scope=$1 and sha256=$2", [build.scope, sha256])).rows[0]?.artifact ?? null;
      },
      loadDraft: loadSource,
      async loadCatalog(base) {
        guard();
        if (!source || source.catalog.locale !== base.locale || source.catalog.catalogHash !== base.catalogHash ||
          source.catalog.mappingHash !== base.mappingHash) fail("STALE_SOURCE");
        return clone(source.catalog);
      },
      async snapshotDigest(base, cells) {
        guard(); return (await client.query<{ hash: string }>(
          "select language_private.digest(jsonb_build_object('catalog',$1::text,'mapping',$2::text,'locale',$3::text,'cells',$4::jsonb)) hash",
          [base.catalogHash, base.mappingHash, base.locale, JSON.stringify(Object.fromEntries(cells.map(cell => [`${cell.id}:${cell.field}`, cell.value])))])).rows[0].hash;
      },
      async readEvidence(sha256, maxBytes) {
        guard(); const proof = source?.saved.revision.reviewEvidence;
        if (!source || !proof || proof.review.evidenceHash !== sha256) return null;
        const result = await client.query<{ body: Uint8Array }>(`select e.body from language_release_private.evidence e
          join language_release_private.evidence_bindings b on b.scope=e.scope and b.sha256=e.sha256
          where e.scope=$1 and e.sha256=$2 and octet_length(e.body)<=$3 and b.draft_id=$4
          and b.reviewed_revision=$5 and b.snapshot_hash=$6 and b.actor_id=$7`,
        [build.scope, sha256, maxBytes, source.saved.draft.draftId, proof.reviewedRevision, proof.snapshotHash, proof.recordedBy]);
        return result.rows[0]?.body ?? null;
      },
      sha256: dependencies.sha256,
      async saveArtifact(artifact) {
        guard(); if (artifact.scope !== build.scope) fail("INVALID_RELEASE");
        await client.query(`insert into language_release_private.artifacts(scope,sha256,artifact)
          values($1,$2,$3::jsonb) on conflict(scope,sha256) do nothing`, [build.scope, artifact.pin.sha256, JSON.stringify(artifact)]);
        const persisted = await client.query<{ equal: boolean }>(
          "select artifact=$3::jsonb as equal from language_release_private.artifacts where scope=$1 and sha256=$2",
          [build.scope, artifact.pin.sha256, JSON.stringify(artifact)]);
        if (persisted.rows[0]?.equal !== true) fail("INVALID_RELEASE");
      },
      async appendAudit(event) {
        guard(); if (event.scope !== build.scope || event.actorId !== actor.subject) fail("INVALID_REQUEST");
        await client.query("insert into language_release_private.audit(scope,sequence,actor_id,request_id,event) values($1,$2,$3,$4,$5::jsonb)",
          [build.scope, event.sequence, actor.subject, event.requestId, JSON.stringify(event)]);
      },
      async writeRelease(state) {
        guard();
        const result = await client.query<{ sequence: number }>(
          "update language_release_private.heads set value=$2::jsonb where scope=$1 and sequence=$3 returning sequence",
          [build.scope, JSON.stringify(state), state.sequence - 1]);
        if (result.rows.length !== 1) fail("RELEASE_CONFLICT");
      },
      async saveReceipt(actorId, requestId, receipt) {
        guard(); if (actorId !== actor.subject) fail("INVALID_REQUEST");
        await client.query("insert into language_release_private.receipts(scope,actor_id,request_id,sequence,receipt) values($1,$2,$3,$4,$5::jsonb)",
          [build.scope, actorId, requestId, receipt.result.sequence, JSON.stringify(receipt)]);
      },
    };
    return { tx, loadSource };
  }
  const repository: LanguageReleaseRepository = {
    transact: (scope, run) => transaction(scope, (client, actor) => run(ports(client, actor).tx)),
  };
  return {
    repository,
    async retainEvidence(input: { requestId: string; draftId: string; reviewedRevision: number; snapshotHash: string; body: Uint8Array }) {
      if (!uuid(input.requestId) || !uuid(input.draftId) || !Number.isSafeInteger(input.reviewedRevision) ||
        input.reviewedRevision < 1 || !hash(input.snapshotHash) || !(input.body instanceof Uint8Array) ||
        !input.body.byteLength || input.body.byteLength > 10 * 1024 * 1024) fail("INVALID_REQUEST");
      const request = { ...input, body: input.body.slice() };
      const sha256 = await dependencies.sha256(request.body);
      if (!hash(sha256)) fail("EVIDENCE_UNAVAILABLE");
      return transaction(build.scope, async (client, actor) => {
        const { tx, loadSource } = ports(client, actor); await tx.authorize();
        await tx.readRelease();
        const prior = await client.query<{ same: boolean }>(`select sha256=$4 and draft_id=$5::uuid and
          reviewed_revision=$6 and snapshot_hash=$7 as same from language_release_private.evidence_bindings
          where scope=$1 and actor_id=$2 and request_id=$3`,
        [build.scope, actor.subject, request.requestId, sha256, request.draftId, request.reviewedRevision, request.snapshotHash]);
        if (prior.rows.length) {
          if (prior.rows[0].same !== true) fail("IDEMPOTENCY_CONFLICT");
          return { sha256, bytes: request.body.byteLength, replayed: true };
        }
        const saved = await loadSource(request.draftId, request.reviewedRevision);
        if (saved.draft.revision !== request.reviewedRevision || saved.draft.state !== "submitted" ||
          saved.revision.state !== "submitted" || saved.revision.reviewEvidenceId || !saved.draft.sourceCurrent ||
          saved.revision.snapshotHash !== request.snapshotHash) fail("APPROVAL_REQUIRED");
        await client.query(`insert into language_release_private.evidence(scope,sha256,body,created_by)
          values($1,$2,$3,$4) on conflict(scope,sha256) do nothing`, [build.scope, sha256, request.body, actor.subject]);
        const stored = await client.query<{ same: boolean }>(
          "select body=$3::bytea as same from language_release_private.evidence where scope=$1 and sha256=$2", [build.scope, sha256, request.body]);
        if (stored.rows[0]?.same !== true) fail("EVIDENCE_UNAVAILABLE");
        await client.query(`insert into language_release_private.evidence_bindings
          (scope,sha256,draft_id,reviewed_revision,snapshot_hash,actor_id,request_id) values($1,$2,$3,$4,$5,$6,$7)`,
        [build.scope, sha256, request.draftId, request.reviewedRevision, request.snapshotHash, actor.subject, request.requestId]);
        return { sha256, bytes: request.body.byteLength, replayed: false };
      });
    },
  };
}
