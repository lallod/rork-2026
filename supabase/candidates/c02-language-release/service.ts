import { validateLanguagePackBuild, validateLanguageRelease, type LanguagePackBuild,
  type TrustedLanguageRelease } from "../../../packages/shared/src/languagePackContract.ts";
import { LanguageReleaseError, produceReviewedLanguagePackage, type LanguageProducerPorts,
  type PreparedLanguagePackage, type LanguagePackageProvenance } from "./producer.ts";

export const LANGUAGE_RELEASE_COMMAND_FORMAT = "kurdlove.language-release-command.v1";
type Envelope = { format: typeof LANGUAGE_RELEASE_COMMAND_FORMAT; requestId: string; scope: string;
  expectedSequence: number; reason: string };
export type LanguageReleaseCommand = Envelope & (
  | { operation: "activate"; draftId: string; revision: number }
  | { operation: "rollback"; targetSha256: string }
  | { operation: "bundled" }
);
export type LanguageReleaseState = { sequence: number; release: TrustedLanguageRelease };
export type LanguageReleaseAudit = { requestId: string; actorId: string; scope: string; sequence: number;
  operation: LanguageReleaseCommand["operation"]; reason: string; previous: TrustedLanguageRelease;
  next: TrustedLanguageRelease; provenance: LanguagePackageProvenance | null };
export type LanguageReleaseReceipt = { intent: string; result: LanguageReleaseState };
export type LanguageReleaseTransaction = LanguageProducerPorts & {
  authorize(): Promise<{ actorId: string }>;
  readRelease(): Promise<LanguageReleaseState>;
  readReceipt(actorId: string, requestId: string): Promise<LanguageReleaseReceipt | null>;
  readArtifact(sha256: string): Promise<PreparedLanguagePackage | null>;
  saveArtifact(artifact: PreparedLanguagePackage): Promise<void>;
  appendAudit(event: LanguageReleaseAudit): Promise<void>;
  writeRelease(state: LanguageReleaseState): Promise<void>;
  saveReceipt(actorId: string, requestId: string, receipt: LanguageReleaseReceipt): Promise<void>;
};
export type LanguageReleaseRepository = {
  // The adapter MUST lock the scope and source/review rows, recheck authorization, and commit all
  // artifact/audit/head/receipt writes atomically. This interface alone is not a persistence adapter.
  transact<T>(scope: string, run: (transaction: LanguageReleaseTransaction) => Promise<T>): Promise<T>;
};
function fail(code: ConstructorParameters<typeof LanguageReleaseError>[0]): never { throw new LanguageReleaseError(code); }
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const uuid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.exec(v)?.[0] === v;
const hash = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.exec(v)?.[0] === v;
const integer = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) < Number.MAX_SAFE_INTEGER - 1;
const samePin = (a: PreparedLanguagePackage["pin"], b: PreparedLanguagePackage["pin"]) =>
  a.sha256 === b.sha256 && a.bytes === b.bytes && a.version === b.version;
function sameArtifact(a: PreparedLanguagePackage, b: PreparedLanguagePackage) {
  return a.scope === b.scope && a.body === b.body && samePin(a.pin, b.pin) &&
    Object.keys(a.provenance).length === Object.keys(b.provenance).length &&
    (Object.keys(a.provenance) as Array<keyof LanguagePackageProvenance>).every(key => a.provenance[key] === b.provenance[key]);
}

export function decodeLanguageReleaseCommand(raw: string): LanguageReleaseCommand {
  if (typeof raw !== "string" || new TextEncoder().encode(raw).byteLength > 8192) fail("INVALID_REQUEST");
  let row: Record<string, unknown>;
  try { row = JSON.parse(raw); } catch { return fail("INVALID_REQUEST"); }
  if (!row || typeof row !== "object" || Array.isArray(row)) fail("INVALID_REQUEST");
  const keys = ["format", "requestId", "scope", "expectedSequence", "reason", "operation"];
  if (row.operation === "activate") keys.push("draftId", "revision");
  else if (row.operation === "rollback") keys.push("targetSha256");
  else if (row.operation !== "bundled") fail("INVALID_REQUEST");
  if (Object.keys(row).length !== keys.length || keys.some(key => !Object.hasOwn(row, key)) ||
    row.format !== LANGUAGE_RELEASE_COMMAND_FORMAT || !uuid(row.requestId) || !hash(row.scope) ||
    !integer(row.expectedSequence) || typeof row.reason !== "string" || !row.reason.trim() || row.reason.length > 1000 ||
    /[\u0000-\u001f\u007f-\u009f\ufffe\uffff]/.test(row.reason) ||
    new TextDecoder("utf-8", { fatal: true }).decode(new TextEncoder().encode(row.reason)) !== row.reason) fail("INVALID_REQUEST");
  const envelope: Envelope = { format: LANGUAGE_RELEASE_COMMAND_FORMAT, requestId: row.requestId,
    scope: row.scope, expectedSequence: row.expectedSequence, reason: row.reason };
  if (row.operation === "activate") {
    if (!uuid(row.draftId) || !integer(row.revision) || row.revision < 1) fail("INVALID_REQUEST");
    return { ...envelope, operation: "activate", draftId: row.draftId, revision: row.revision };
  }
  if (row.operation === "rollback") {
    if (!hash(row.targetSha256)) fail("INVALID_REQUEST");
    return { ...envelope, operation: "rollback", targetSha256: row.targetSha256 };
  }
  return { ...envelope, operation: "bundled" };
}

export function createLanguageReleaseCandidate(buildInput: LanguagePackBuild, repository: LanguageReleaseRepository) {
  const build = validateLanguagePackBuild(clone(buildInput));
  function state(value: LanguageReleaseState): LanguageReleaseState {
    if (!value || !integer(value.sequence)) fail("INVALID_RELEASE");
    const release = validateLanguageRelease(build, value.release);
    if (!release || value.sequence === 0 && (release.active !== null || release.fallback !== null) ||
      [release.active, release.fallback].some(pin => pin && pin.version > value.sequence)) fail("INVALID_RELEASE");
    return { sequence: value.sequence, release };
  }
  return async (raw: string) => {
    const command = decodeLanguageReleaseCommand(raw);
    if (command.scope !== build.scope) fail("INVALID_REQUEST");
    const intent = JSON.stringify(command);
    return repository.transact(build.scope, async tx => {
      const { actorId } = await tx.authorize();
      if (!uuid(actorId)) fail("INVALID_RELEASE");
      const head = state(clone(await tx.readRelease()));
      const receipt = await tx.readReceipt(actorId, command.requestId);
      if (receipt) {
        if (receipt.intent !== intent) fail("IDEMPOTENCY_CONFLICT");
        const result = state(clone(receipt.result));
        if (result.sequence > head.sequence) fail("INVALID_RELEASE");
        return { replayed: true, result, head };
      }
      if (command.expectedSequence !== head.sequence) fail("RELEASE_CONFLICT");
      const sequence = head.sequence + 1;
      let artifact: PreparedLanguagePackage | null = null;
      let next: TrustedLanguageRelease;
      if (command.operation === "bundled") {
        if (head.release.active === null) fail("NO_CHANGE");
        next = { scope: build.scope, active: null, fallback: null };
      } else {
        if (command.operation === "activate") {
          artifact = await produceReviewedLanguagePackage(build,
            { draftId: command.draftId, revision: command.revision, version: sequence }, tx);
          if (head.release.active) {
            const current = await tx.readArtifact(head.release.active.sha256);
            if (!current || current.scope !== build.scope || !samePin(current.pin, head.release.active)) fail("INVALID_RELEASE");
            if (current.provenance.draftId === artifact.provenance.draftId &&
              current.provenance.revision === artifact.provenance.revision) fail("NO_CHANGE");
            const previous = await produceReviewedLanguagePackage(build, { draftId: current.provenance.draftId,
              revision: current.provenance.revision, version: current.pin.version }, tx);
            if (!sameArtifact(previous, current)) fail("INVALID_RELEASE");
          }
        } else {
          // Only the explicitly recorded previous release is eligible; never pick an arbitrary cached package.
          if (head.release.fallback?.sha256 !== command.targetSha256) fail("INVALID_RELEASE");
          const stored = await tx.readArtifact(command.targetSha256);
          if (!stored || stored.scope !== build.scope ||
            !samePin(stored.pin, head.release.fallback)) fail("INVALID_RELEASE");
          artifact = await produceReviewedLanguagePackage(build, { draftId: stored.provenance.draftId,
            revision: stored.provenance.revision, version: stored.pin.version }, tx);
          if (!sameArtifact(artifact, stored)) fail("INVALID_RELEASE");
        }
        // A rollback clears fallback: the version being rolled back must not be silently used offline.
        next = { scope: build.scope, active: artifact.pin,
          fallback: command.operation === "activate" ? head.release.active : null };
      }
      const result = state({ sequence, release: next });
      if (artifact) await tx.saveArtifact(artifact);
      await tx.appendAudit({ requestId: command.requestId, actorId, scope: build.scope, sequence,
        operation: command.operation, reason: command.reason, previous: head.release, next: result.release,
        provenance: artifact?.provenance ?? null });
      await tx.writeRelease(result);
      await tx.saveReceipt(actorId, command.requestId, { intent, result });
      return { replayed: false, result, head: result };
    });
  };
}
