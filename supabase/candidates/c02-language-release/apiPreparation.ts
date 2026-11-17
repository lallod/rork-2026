// Server-only, read-only candidate. A preparation is NOT a commit or an authorization proof.
// The future fixed RPC must authenticate the producer and recheck these observations under locks.
import { validateLanguagePackBuild, type LanguagePackBuild } from "../../../packages/shared/src/languagePackContract.ts";
import { LanguageReleaseError, type PreparedLanguagePackage, type ReleaseCatalog,
  type SavedLanguageDraft } from "./producer.ts";
import type { VerifiedLanguageActor } from "./repository.ts";
import { createLanguageReleaseCandidate, decodeLanguageReleaseCommand, type LanguageReleaseAudit,
  type LanguageReleaseCommand, type LanguageReleaseReceipt, type LanguageReleaseState,
  type LanguageReleaseTransaction } from "./service.ts";

export type LanguageReleasePreparationReads = Pick<LanguageReleaseTransaction,
  "authorize" | "readRelease" | "readReceipt" | "readArtifact" | "loadDraft" |
  "loadCatalog" | "snapshotDigest" | "readEvidence" | "sha256">;
type SourceObservation = {
  saved: SavedLanguageDraft;
  catalog: ReleaseCatalog;
  snapshotDigest: string;
  evidence: { sha256: string; bytes: number };
};
export type LanguageReleaseObservations = {
  build: LanguagePackBuild;
  actorId: string;
  actorExpiresAt: number;
  head: LanguageReleaseState;
  receipt: LanguageReleaseReceipt | null;
  artifacts: Array<{ sha256: string; artifact: PreparedLanguagePackage | null }>;
  sources: SourceObservation[];
};
export type LanguageReleasePreparation = {
  format: "kurdlove.language-release-preparation.v1";
  status: "prepared";
  command: LanguageReleaseCommand;
  intent: string;
  observations: LanguageReleaseObservations;
  // Even a replay is only an observation until a fresh authorized RPC confirms its receipt.
  proposed: { replayed: boolean; result: LanguageReleaseState; head: LanguageReleaseState };
  writes: null | { artifact: PreparedLanguagePackage | null; audit: LanguageReleaseAudit;
    head: LanguageReleaseState; receipt: LanguageReleaseReceipt };
};
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const uuid = (value: unknown) => typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.exec(value)?.[0] === value;
const hash = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.exec(value)?.[0] === value;
function fail(): never { throw new LanguageReleaseError("RELEASE_UNAVAILABLE"); }

export async function prepareLanguageReleaseCommand(buildInput: LanguagePackBuild, raw: string,
  verifiedActor: VerifiedLanguageActor, reads: LanguageReleasePreparationReads): Promise<LanguageReleasePreparation> {
  const build = validateLanguagePackBuild(clone(buildInput)), command = decodeLanguageReleaseCommand(raw);
  if (command.scope !== build.scope) throw new LanguageReleaseError("INVALID_REQUEST");
  // This value must originate from the existing online Auth verifier, never client JSON.
  const actor = clone(verifiedActor);
  const live = () => {
    if (!actor || !uuid(actor.subject) || actor.role !== "authenticated" || !Number.isFinite(actor.expiresAt) ||
      actor.expiresAt * 1000 <= Date.now() || actor.aal !== undefined && !["aal1", "aal2"].includes(actor.aal)) fail();
  };
  live();
  let authorized = false, head: LanguageReleaseState | undefined, receiptRead = false;
  let receipt: LanguageReleaseReceipt | null = null;
  const artifacts: LanguageReleaseObservations["artifacts"] = [], sources: SourceObservation[] = [];
  let source: Partial<SourceObservation> | undefined;
  let artifactWrite: PreparedLanguagePackage | null = null, auditWrite: LanguageReleaseAudit | undefined;
  let headWrite: LanguageReleaseState | undefined, receiptWrite: LanguageReleaseReceipt | undefined;
  let phase: "read" | "artifact" | "audit" | "head" | "receipt" = "read";
  const guard = () => { live(); if (!authorized) fail(); };
  const readGuard = () => { guard(); if (phase !== "read") fail(); };
  const finishSource = () => {
    if (!source) return;
    if (!source.saved || !source.catalog || !source.snapshotDigest || !source.evidence) fail();
    sources.push(clone(source as SourceObservation)); source = undefined;
  };
  // This compatibility callback holds no database transaction or cross-request lock.
  // Reuse the real command/producer logic. All four mutation ports collect values only;
  // none is delegated to a database, HTTP client, queue, or caller-supplied write method.
  const proposed = await createLanguageReleaseCandidate(build, {
    async transact(scope, run) {
      if (scope !== build.scope) fail();
      return run({
        async authorize() {
          live();
          if (authorized) fail();
          const identity = await reads.authorize();
          live(); if (!identity || identity.actorId !== actor.subject) fail();
          authorized = true; return { actorId: actor.subject };
        },
        async readRelease() {
          readGuard(); if (head) fail();
          head = clone(await reads.readRelease()); live(); return clone(head);
        },
        async readReceipt(actorId, requestId) {
          readGuard();
          if (!head || receiptRead || actorId !== actor.subject || requestId !== command.requestId) fail();
          receipt = clone(await reads.readReceipt(actorId, requestId)); receiptRead = true;
          live(); return clone(receipt);
        },
        async readArtifact(sha256) {
          readGuard();
          if (!hash(sha256) || artifacts.length >= 2 || artifacts.some(item => item.sha256 === sha256)) fail();
          const artifact = clone(await reads.readArtifact(sha256));
          live(); artifacts.push({ sha256, artifact }); return clone(artifact);
        },
        async loadDraft(draftId, revision) {
          readGuard(); finishSource();
          if (sources.length >= 2) fail();
          const saved = clone(await reads.loadDraft(draftId, revision)); live();
          if (saved.draft.draftId !== draftId || saved.revision.revision !== revision ||
            sources.some(item => item.saved.draft.draftId === draftId && item.saved.revision.revision === revision)) fail();
          source = { saved }; return clone(saved);
        },
        async loadCatalog(base) {
          readGuard(); if (!source?.saved || source.catalog) fail();
          source.catalog = clone(await reads.loadCatalog(clone(base))); live();
          return clone(source.catalog);
        },
        async snapshotDigest(base, cells) {
          readGuard(); if (!source?.catalog || source.snapshotDigest) fail();
          const digest = await reads.snapshotDigest(clone(base), clone(cells)); live();
          if (!hash(digest)) fail(); source.snapshotDigest = digest; return digest;
        },
        async readEvidence(sha256, maxBytes) {
          readGuard(); if (!source?.snapshotDigest || source.evidence || !hash(sha256)) fail();
          const value = await reads.readEvidence(sha256, maxBytes); live();
          if (!(value instanceof Uint8Array) || !value.byteLength || value.byteLength > maxBytes) return null;
          const bytes = new Uint8Array(value);
          source.evidence = { sha256, bytes: bytes.byteLength };
          return bytes;
        },
        async sha256(value) {
          readGuard(); const digest = await reads.sha256(typeof value === "string" ? value : new Uint8Array(value));
          live(); if (!hash(digest)) fail(); return digest;
        },
        async saveArtifact(artifact) {
          readGuard(); finishSource(); artifactWrite = clone(artifact); phase = "artifact";
        },
        async appendAudit(event) {
          guard(); if (!["read", "artifact"].includes(phase)) fail(); finishSource();
          auditWrite = clone(event); phase = "audit";
        },
        async writeRelease(value) {
          guard(); if (phase !== "audit") fail(); headWrite = clone(value); phase = "head";
        },
        async saveReceipt(actorId, requestId, value) {
          guard(); if (phase !== "head" || actorId !== actor.subject || requestId !== command.requestId) fail();
          receiptWrite = clone(value); phase = "receipt";
        },
      });
    },
  })(JSON.stringify(command));
  live(); finishSource();
  if (!authorized || !head || !receiptRead || proposed.replayed && (auditWrite || headWrite || receiptWrite || artifactWrite) ||
    !proposed.replayed && (!auditWrite || !headWrite || !receiptWrite)) fail();
  return clone({ format: "kurdlove.language-release-preparation.v1", status: "prepared", command,
    intent: JSON.stringify(command), observations: { build, actorId: actor.subject, actorExpiresAt: actor.expiresAt,
      head, receipt, artifacts, sources }, proposed,
    writes: proposed.replayed ? null : { artifact: artifactWrite, audit: auditWrite!, head: headWrite!, receipt: receiptWrite! } });
}
