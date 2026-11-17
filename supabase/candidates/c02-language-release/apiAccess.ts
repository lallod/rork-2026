// Server-only candidate. Private observations never form a browser-facing read API.
import { createHash, createHmac } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { validateLanguagePackBuild, type LanguagePackBuild } from "../../../packages/shared/src/languagePackContract.ts";
import { createLanguageReleaseApiCommit } from "./apiCommit.ts";
import type { LanguageReleasePreparationReads } from "./apiPreparation.ts";
import { projectLanguageReleaseState, type LanguageEvidenceUpload } from "./gateway.ts";
import { LanguageReleaseError, type PreparedLanguagePackage, type ReleaseCatalog, type SavedLanguageDraft } from "./producer.ts";
import type { VerifiedLanguageActor } from "./repository.ts";
import { decodeLanguageReleaseCommand, type LanguageReleaseReceipt, type LanguageReleaseState } from "./service.ts";

export type LanguageReleaseApiMethod = "admin_language_release_read" | "admin_language_release_evidence" | "admin_language_release_commit";
export type LanguageReleaseApiCall = (method: LanguageReleaseApiMethod, parameters: { payload: string; proof: string }) => Promise<unknown>;
export type LanguageReleaseProducerKey = { enabled?: boolean; keyId?: string; key?: Uint8Array };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const uuid = (value: unknown) => typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.exec(value)?.[0] === value;
const hash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.exec(value)?.[0] === value;
const positive = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0 && Number(value) < Number.MAX_SAFE_INTEGER - 1;
const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const evidenceLimit = 10 * 1024 * 1024;
function fail(): never { throw new LanguageReleaseError("RELEASE_UNAVAILABLE"); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail();
  return value as Record<string, unknown>;
}
function exact(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) fail();
}

export function createLanguageReleaseApiAccess(buildInput: LanguagePackBuild, verifiedActor: VerifiedLanguageActor,
  options: LanguageReleaseProducerKey, rpc: LanguageReleaseApiCall) {
  const build = validateLanguagePackBuild(clone(buildInput)), actor = clone(verifiedActor), enabled = options.enabled === true;
  if (enabled && (!uuid(options.keyId) || !(options.key instanceof Uint8Array) || options.key.byteLength !== 32)) fail();
  const keyId = options.keyId, key = enabled ? Buffer.from(options.key!) : Buffer.alloc(0);
  let disposed = false, busy = false;
  const live = () => {
    if (!enabled || disposed || !uuid(actor.subject) || actor.role !== "authenticated" || !Number.isSafeInteger(actor.expiresAt) ||
      actor.expiresAt <= Date.now() / 1000 || actor.aal !== undefined && !["aal1", "aal2"].includes(actor.aal)) fail();
  };
  const commit = createLanguageReleaseApiCommit(build, { enabled, keyId, key }, async (packet, identity) => {
    live(); if (!isDeepStrictEqual(identity, actor)) fail();
    const value = await rpc("admin_language_release_commit", packet); live(); return value;
  });
  async function signed(purpose: "read" | "evidence", request: Record<string, unknown>) {
    live();
    const issuedAt = Math.floor(Date.now() / 1000), expiresAt = Math.min(issuedAt + 60, actor.expiresAt);
    const payload = JSON.stringify({ format: `kurdlove.language-release-${purpose}.v1`, keyId, issuedAt, expiresAt,
      actorId: actor.subject, actorExpiresAt: actor.expiresAt, request });
    if (Buffer.byteLength(payload, "utf8") > (purpose === "read" ? 4096 : 14 * 1024 * 1024)) fail();
    const proof = createHmac("sha256", key).update(`KurdLove/C02/${purpose}/v1\n`).update(payload, "utf8").digest("hex");
    const value = await rpc(purpose === "read" ? "admin_language_release_read" : "admin_language_release_evidence", { payload, proof });
    live(); return value;
  }
  async function exclusive<T>(run: () => Promise<T>): Promise<T> {
    live(); if (busy) fail(); busy = true;
    try { return await run(); } finally { busy = false; }
  }
  function reads(requestId: string): LanguageReleasePreparationReads {
    let context: { head: LanguageReleaseState; receipt: LanguageReleaseReceipt | null } | undefined;
    let source: { saved: SavedLanguageDraft; catalog: ReleaseCatalog; snapshotDigest: string; evidence: Uint8Array | null } | undefined;
    const guard = () => { live(); if (!context) fail(); };
    return {
      async authorize() {
        live(); if (context) fail();
        const row = object(await signed("read", { operation: "context", scope: build.scope, requestId }));
        exact(row, ["build", "actorId", "actorExpiresAt", "head", "receipt"]);
        if (!isDeepStrictEqual(row.build, build) || row.actorId !== actor.subject || row.actorExpiresAt !== actor.expiresAt) fail();
        const head = projectLanguageReleaseState(build, row.head);
        let receipt: LanguageReleaseReceipt | null = null;
        if (row.receipt !== null) {
          const record = object(row.receipt); exact(record, ["intent", "result"]);
          if (typeof record.intent !== "string" || Buffer.byteLength(record.intent) > 8192) fail();
          const result = projectLanguageReleaseState(build, record.result);
          if (result.sequence > head.sequence) fail();
          receipt = { intent: record.intent, result };
        }
        context = { head, receipt }; return { actorId: actor.subject };
      },
      async readRelease() { guard(); return clone(context!.head); },
      async readReceipt(actorId, requestedId) {
        guard(); if (actorId !== actor.subject || requestedId !== requestId) fail(); return clone(context!.receipt);
      },
      async readArtifact(sha256) {
        guard(); if (!hash(sha256)) fail();
        const value = await signed("read", { operation: "artifact", scope: build.scope, sha256 });
        if (value === null) return null;
        const row = object(value); exact(row, ["scope", "body", "pin", "provenance"]);
        const pin = object(row.pin);
        if (row.scope !== build.scope || typeof row.body !== "string" || Buffer.byteLength(row.body) > 2 * 1024 * 1024 ||
          digest(row.body) !== sha256 || pin.sha256 !== sha256 || pin.bytes !== Buffer.byteLength(row.body) || !positive(pin.version)) fail();
        return clone(row) as PreparedLanguagePackage;
      },
      async loadDraft(draftId, revision) {
        guard(); if (!uuid(draftId) || !positive(revision)) fail();
        const row = object(await signed("read", { operation: "source", scope: build.scope, draftId, revision }));
        exact(row, ["saved", "catalog", "snapshotDigest", "evidence"]);
        const saved = object(row.saved) as SavedLanguageDraft, catalog = object(row.catalog) as ReleaseCatalog;
        if (saved.draft?.draftId !== draftId || saved.revision?.revision !== revision || !Array.isArray(saved.cells) || !hash(row.snapshotDigest)) fail();
        let evidence: Buffer | null = null;
        if (row.evidence !== null) {
          const retained = object(row.evidence); exact(retained, ["sha256", "bytes", "bodyBase64"]);
          if (!positive(retained.bytes) || Number(retained.bytes) > evidenceLimit || !hash(retained.sha256) ||
            typeof retained.bodyBase64 !== "string" || retained.bodyBase64.length !== 4 * Math.ceil(Number(retained.bytes) / 3)) fail();
          evidence = Buffer.from(retained.bodyBase64, "base64");
          if (evidence.toString("base64") !== retained.bodyBase64 || evidence.byteLength !== retained.bytes ||
            digest(evidence) !== retained.sha256 || saved.revision.reviewEvidence?.review.evidenceHash !== retained.sha256) fail();
        }
        source = { saved: clone(saved), catalog: clone(catalog), snapshotDigest: row.snapshotDigest, evidence };
        return clone(saved);
      },
      async loadCatalog(base) {
        guard(); if (!source || !isDeepStrictEqual(base, source.saved.draft.base)) fail(); return clone(source.catalog);
      },
      async snapshotDigest(base, cells) {
        guard();
        const entries = (items: typeof cells) => Object.fromEntries(items.map(cell => [`${cell.id}:${cell.field}`, cell.value]));
        if (!source || !isDeepStrictEqual(base, source.saved.draft.base) || cells.length !== source.saved.cells.length ||
          !isDeepStrictEqual(entries(cells), entries(source.saved.cells))) fail();
        return source.snapshotDigest;
      },
      async readEvidence(sha256, maxBytes) {
        guard(); if (!source?.evidence || !positive(maxBytes) || maxBytes > evidenceLimit || source.evidence.byteLength > maxBytes ||
          source.saved.revision.reviewEvidence?.review.evidenceHash !== sha256) return null;
        return new Uint8Array(source.evidence);
      },
      async sha256(value) { guard(); return digest(value); },
    };
  }
  return {
    execute: (raw: string) => exclusive(async () => {
      const command = decodeLanguageReleaseCommand(raw);
      if (command.scope !== build.scope) throw new LanguageReleaseError("INVALID_REQUEST");
      return commit.execute(raw, actor, reads(command.requestId));
    }),
    readState: () => exclusive(async () => projectLanguageReleaseState(build,
      await signed("read", { operation: "state", scope: build.scope }))),
    retainEvidence: (input: LanguageEvidenceUpload) => exclusive(async () => {
      if (!uuid(input.requestId) || !uuid(input.draftId) || !positive(input.reviewedRevision) || !hash(input.snapshotHash) ||
        !(input.body instanceof Uint8Array) || !input.body.byteLength || input.body.byteLength > evidenceLimit) {
        throw new LanguageReleaseError("INVALID_REQUEST");
      }
      const body = Buffer.from(input.body), sha256 = digest(body);
      try {
        const row = object(await signed("evidence", { scope: build.scope, requestId: input.requestId, draftId: input.draftId,
          reviewedRevision: input.reviewedRevision, snapshotHash: input.snapshotHash, sha256, bodyBase64: body.toString("base64") }));
        exact(row, ["sha256", "bytes", "replayed"]);
        if (row.sha256 !== sha256 || row.bytes !== body.byteLength || typeof row.replayed !== "boolean") fail();
        return { sha256, bytes: body.byteLength, replayed: row.replayed };
      } finally { body.fill(0); }
    }),
    dispose() { disposed = true; key.fill(0); commit.dispose(); },
  };
}
