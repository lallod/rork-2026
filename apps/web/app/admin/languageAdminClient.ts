import { decodeLanguageDraftCommand, LANGUAGE_DRAFT_FORMAT, type LanguageDraftBase, type LanguageDraftCommand } from "../../../../packages/shared/src/languageDraftContract";
import { decodeLanguageDraftQuery, projectLanguageDraftRead, type LanguageDraftQuery } from "../../../../packages/shared/src/languageDraftReadContract";
import { validateLanguagePackBuild, validateLanguageRelease, type LanguagePackBuild, type TrustedLanguageRelease } from "../../../../packages/shared/src/languagePackContract";
import type { LanguageReleaseCommand, LanguageReleaseState } from "../../../../supabase/candidates/c02-language-release/service";

export type LanguageAdminConfiguration = { build: LanguagePackBuild; base: LanguageDraftBase;
  writeUrl: string; readUrl: string; releaseUrl: string; draftEnabled: boolean; releaseEnabled: boolean };
export type LanguageAdminSession = { actorId: string; token: string };
export type PendingLanguageRequest = { actorId: string; kind: "draft" | "release" | "evidence";
  payload: Record<string, unknown> };
export type EvidenceMetadata = { scope: string; requestId: string; draftId: string;
  reviewedRevision: number; snapshotHash: string; sha256: string };
export type LanguageMutationResult = { kind: PendingLanguageRequest["kind"]; draftId?: string; replayed: boolean; evidence?: EvidenceMetadata };
export class LanguageAdminError extends Error {
  constructor(message: string, readonly uncertain = false, readonly confirmedRejection = false) { super(message); }
}
const uuid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.exec(v)?.[0] === v;
const hash = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.exec(v)?.[0] === v;
const positive = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0 && (v as number) < Number.MAX_SAFE_INTEGER - 1;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const object = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Invalid response");
  return v as Record<string, unknown>;
};
const messages: Record<string, string> = {
  UNAUTHORIZED: "Sign in again before continuing.", FORBIDDEN: "This account cannot perform this action.",
  RELEASE_DISABLED: "Language release access is not enabled.", DRAFT_UNAVAILABLE: "Draft access is unavailable.",
  RELEASE_CONFLICT: "The release changed. Refresh its current version before continuing.",
  REVISION_CONFLICT: "The draft changed. Load its current revision before continuing.",
  STALE_CATALOG: "The source catalogue changed. Export and check a fresh workbook.",
  STALE_SOURCE: "The source build changed. Refresh before continuing.",
  REVIEW_NOT_READY: "This draft has unresolved review requirements.",
  APPROVAL_REQUIRED: "A current reviewed and approved revision is required.",
  EVIDENCE_HASH_MISMATCH: "The selected document does not match its recorded fingerprint.",
  EVIDENCE_UNAVAILABLE: "The original review document is unavailable for this revision.",
  SNAPSHOT_MISMATCH: "The reviewed snapshot no longer matches this revision.",
  REQUEST_TOO_LARGE: "This request exceeds the permitted size.",
  NO_CHANGE: "This version is already selected.", RATE_LIMITED: "Too many requests. Wait and try again.",
  INVALID_REQUEST: "The request is invalid. Reload the checked proposal before continuing.",
  DRAFT_NOT_FOUND: "This draft is no longer available.", REVISION_NOT_FOUND: "This revision is no longer available.",
  INVALID_CURSOR: "The list changed. Reload it before continuing.",
  IDEMPOTENCY_CONFLICT: "The saved request ID conflicts with another operation. Reopen Languages before continuing.",
  INVALID_TRANSITION: "This action is unavailable for the current draft state. Refresh its revision.",
  REVISION_LIMIT: "This draft has reached its revision limit.", UNKNOWN_TEXT_ID: "The proposal contains an unknown text entry.",
  PARAMETER_MISMATCH: "A translation does not preserve its required parameters.", INVALID_CATALOG: "The source catalogue is invalid.",
  NO_CHANGES: "There are no new changes to save.", REVIEW_SNAPSHOT_CONFLICT: "The reviewed snapshot changed. Refresh the draft.",
  REVIEW_EVIDENCE_INVALID: "The review evidence is invalid for this revision.",
};
export function languageReleaseState(build: LanguagePackBuild, raw: unknown): LanguageReleaseState {
  const value = object(raw);
  if (!Number.isSafeInteger(value.sequence) || (value.sequence as number) < 0 || (value.sequence as number) >= Number.MAX_SAFE_INTEGER - 1) throw new Error("Invalid release state");
  const release = validateLanguageRelease(build, value.release as TrustedLanguageRelease);
  if (!release || [release.active, release.fallback].some(pin => pin && pin.version > (value.sequence as number))) throw new Error("Invalid release state");
  return { sequence: value.sequence as number, release };
}
function releaseCommand(raw: Record<string, unknown>, scope: string): LanguageReleaseCommand {
  const keys = ["format", "requestId", "scope", "expectedSequence", "reason", "operation"];
  if (raw.operation === "activate") keys.push("draftId", "revision");
  else if (raw.operation === "rollback") keys.push("targetSha256");
  else if (raw.operation !== "bundled") throw new Error("Invalid operation");
  if (Object.keys(raw).length !== keys.length || keys.some(key => !Object.hasOwn(raw, key)) ||
    raw.format !== "kurdlove.language-release-command.v1" || !uuid(raw.requestId) || raw.scope !== scope ||
    !Number.isSafeInteger(raw.expectedSequence) || (raw.expectedSequence as number) < 0 || (raw.expectedSequence as number) >= Number.MAX_SAFE_INTEGER - 1 ||
    typeof raw.reason !== "string" || !raw.reason.trim() || raw.reason.length > 1000 || /[\u0000-\u001f\u007f-\u009f\ufffe\uffff]/.test(raw.reason) ||
    new TextDecoder().decode(new TextEncoder().encode(raw.reason)) !== raw.reason ||
    raw.operation === "activate" && (!uuid(raw.draftId) || !positive(raw.revision)) ||
    raw.operation === "rollback" && !hash(raw.targetSha256)) throw new Error("Invalid release command");
  return clone(raw) as LanguageReleaseCommand;
}
function evidenceMetadata(raw: Record<string, unknown>, scope: string): EvidenceMetadata {
  if (Object.keys(raw).sort().join() !== ["scope", "requestId", "draftId", "reviewedRevision", "snapshotHash", "sha256"].sort().join() ||
    raw.scope !== scope || !uuid(raw.requestId) || !uuid(raw.draftId) || !positive(raw.reviewedRevision) ||
    !hash(raw.snapshotHash) || !hash(raw.sha256)) throw new Error("Invalid evidence binding");
  return clone(raw) as EvidenceMetadata;
}
function draftReceipt(raw: unknown, command: LanguageDraftCommand) {
  const value = object(raw), result = object(value.result), head = object(value.head);
  const state = command.operation === "approve" ? "approved" : command.operation === "submit" || command.operation === "record-review"
    ? "submitted" : command.operation === "archive" ? "archived" : "draft";
  const revision = command.operation === "create" ? 1 : command.expectedRevision + 1;
  if (value.requestId !== command.requestId || !uuid(value.originalRequestId) || typeof value.replayed !== "boolean" ||
    !value.replayed && value.originalRequestId !== command.requestId || result.operation !== command.operation ||
    !uuid(result.draftId) || command.operation !== "create" && result.draftId !== command.draftId ||
    result.revision !== revision || result.state !== state || !hash(result.snapshotHash) || !hash(result.intentHash) ||
    !uuid(result.auditId) || typeof result.committedAt !== "string" || result.committedAt.length > 40 || !Number.isFinite(Date.parse(result.committedAt)) ||
    !positive(head.revision) || head.revision < revision || !["draft", "submitted", "approved", "archived"].includes(String(head.state)) ||
    head.revision === revision && head.state !== state ||
    command.operation === "record-review" && (!uuid(result.reviewEvidenceId) || result.snapshotHash !== command.snapshotHash) ||
    command.operation === "approve" && result.reviewEvidenceId !== command.reviewEvidenceId) throw new Error("Invalid draft receipt");
  return { kind: "draft" as const, draftId: result.draftId, replayed: value.replayed };
}

export function createLanguageAdminClient(configuration: LanguageAdminConfiguration, dependencies: {
  session(): Promise<LanguageAdminSession | null>;
  journal: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  fetch?: typeof fetch;
}) {
  const config = clone(configuration), build = validateLanguagePackBuild(config.build);
  for (const value of [config.readUrl, config.writeUrl, config.releaseUrl]) {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.href !== value || value.endsWith("/")) throw new Error("Invalid approved language endpoint");
  }
  decodeLanguageDraftCommand(JSON.stringify({ format: LANGUAGE_DRAFT_FORMAT, requestId: "00000000-0000-4000-8000-000000000001",
    operation: "create", base: config.base, changes: [{ id: `runtime.${"0".repeat(64)}`, field: "translation", value: "validation" }] }));
  if (config.base.locale !== build.locale || config.base.catalogHash !== build.sourceHash) throw new Error("Build/source mismatch");
  const fetcher = dependencies.fetch ?? fetch, controllers = new Set<AbortController>();
  let actor: string | null = null, closed = false, writing = false;
  const key = () => `kurdlove.language-request.v1:${build.scope}:${actor}`;
  async function session(signal: AbortSignal) {
    const value = await dependencies.session();
    if (closed || signal.aborted) throw new LanguageAdminError("Request cancelled.");
    if (!value || !uuid(value.actorId) || !value.token || value.token.length > 16384 || /[\s\r\n]/.test(value.token)) throw new LanguageAdminError("Sign in again before continuing.");
    if (actor !== null && actor !== value.actorId) throw new LanguageAdminError("The administrator session changed. Reopen Languages.");
    actor = value.actorId;
    return value;
  }
  function pending(): PendingLanguageRequest | null {
    if (!actor) return null;
    try {
      const raw = dependencies.journal.getItem(key());
      if (!raw) return null;
      if (new TextEncoder().encode(raw).byteLength > 4 * 1024 * 1024 + 1024) throw new Error();
      const item = object(JSON.parse(raw));
      if (item.actorId !== actor || !["draft", "release", "evidence"].includes(String(item.kind))) throw new Error();
      const payload = object(item.payload);
      if (item.kind === "draft") decodeLanguageDraftCommand(JSON.stringify(payload));
      else if (item.kind === "release") releaseCommand(payload, build.scope);
      else evidenceMetadata(payload, build.scope);
      return { actorId: actor, kind: item.kind as PendingLanguageRequest["kind"], payload: clone(payload) };
    } catch { throw new LanguageAdminError("The pending request could not be read. No new write was sent."); }
  }
  async function bounded<T>(run: (signal: AbortSignal) => Promise<T>, mutation: boolean): Promise<T> {
    const controller = new AbortController(); controllers.add(controller);
    let timer: ReturnType<typeof setTimeout>;
    const stopped = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(new LanguageAdminError(mutation
        ? "The result is unconfirmed. Retry the saved request; do not create a new one." : "Request cancelled or timed out.", mutation)), { once: true });
      timer = setTimeout(() => controller.abort(), 30000);
    });
    try { if (closed) throw new LanguageAdminError("This language session is closed."); return await Promise.race([run(controller.signal), stopped]); }
    finally { clearTimeout(timer!); controllers.delete(controller); }
  }
  async function post(url: string, payload: string | Uint8Array, signal: AbortSignal, headers: Record<string, string> = {}) {
    const current = await session(signal);
    const response = await fetcher(url, { method: "POST", redirect: "error", credentials: "omit", cache: "no-store", signal,
      headers: { Authorization: `Bearer ${current.token}`, "Content-Type": "application/json", ...headers }, body: payload as BodyInit });
    if (response.redirected || response.url && response.url !== url || !/^application\/json(?:\s*;.*)?$/i.test(response.headers.get("Content-Type") ?? "")) {
      void response.body?.cancel().catch(() => {}); throw new Error("Invalid server response");
    }
    const limit = url === config.readUrl ? 16 * 1024 * 1024 : 8192;
    const reader = response.body?.getReader(); if (!reader) throw new Error("Missing response");
    const bytes = new Uint8Array(limit); let total = 0;
    const cancel = () => { void reader.cancel().catch(() => {}); };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      while (true) {
        const { value, done } = await reader.read(); if (done) break;
        if (signal.aborted || value.byteLength > limit - total) throw new Error("Invalid response size");
        bytes.set(value, total); total += value.byteLength;
      }
    } finally { signal.removeEventListener("abort", cancel); void reader.cancel().catch(() => {}); reader.releaseLock(); }
    try { await session(signal); }
    catch { throw new LanguageAdminError("The session changed before the result could be confirmed.", true); }
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, total)));
    if (!response.ok) {
      const code = typeof value?.error === "string" ? value.error : "";
      const rejected = response.status >= 400 && response.status < 500 && Object.hasOwn(messages, code);
      throw new LanguageAdminError(messages[code] || "The server did not confirm this request.", !rejected, rejected);
    }
    return value;
  }
  async function mutation(kind: PendingLanguageRequest["kind"], input: Record<string, unknown> | null, file?: Uint8Array): Promise<LanguageMutationResult> {
    if (writing) throw new LanguageAdminError("Wait for the current action to finish.");
    writing = true;
    const bytes = file?.slice();
    try {
      const captured = input === null ? null : clone(input);
      return await bounded(async signal => {
        await session(signal);
        const previous = pending();
        if (previous && input !== null) throw new LanguageAdminError("An earlier request is unconfirmed. Retry the saved request first.", true);
        const operation = captured === null ? previous : { actorId: actor!, kind, payload: { ...captured, requestId: crypto.randomUUID() } };
        if (!operation) throw new LanguageAdminError("No unconfirmed request is saved.");
        let payload = operation.payload;
        if (operation.kind === "draft") {
          if (!config.draftEnabled) throw new LanguageAdminError("Draft writes are not enabled.");
          payload = decodeLanguageDraftCommand(JSON.stringify(payload)).command as unknown as Record<string, unknown>;
          if ("base" in payload && Object.entries(config.base).some(([key, value]) => object(payload.base)[key] !== value)) throw new LanguageAdminError("The draft source changed.");
        } else {
          if (!config.releaseEnabled) throw new LanguageAdminError("Review storage and release access are not enabled.");
          payload = operation.kind === "release" ? releaseCommand(payload, build.scope) as unknown as Record<string, unknown>
            : evidenceMetadata(payload, build.scope) as unknown as Record<string, unknown>;
        }
        if (operation.kind === "evidence") {
          if (!bytes || !bytes.byteLength || bytes.byteLength > 10 * 1024 * 1024 ||
            Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("") !== payload.sha256) {
            throw new LanguageAdminError("Select the original review document before retrying its upload.", Boolean(previous));
          }
          if (!previous) {
            // UUIDv8 binds repeated uploads to the same immutable file/revision, including after reload.
            const identity = JSON.stringify(["kurdlove.review-upload.v1", actor, build.scope, payload.draftId,
              payload.reviewedRevision, payload.snapshotHash, payload.sha256]);
            const hex = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity))), b => b.toString(16).padStart(2, "0")).join("");
            payload.requestId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
          }
        }
        if (signal.aborted || closed) throw new Error("Cancelled before dispatch");
        const record = JSON.stringify({ actorId: actor, kind: operation.kind, payload });
        dependencies.journal.setItem(key(), record);
        if (dependencies.journal.getItem(key()) !== record) throw new Error("Pending request was not retained");
        const url = operation.kind === "draft" ? config.writeUrl : `${config.releaseUrl}/${operation.kind === "release" ? "command" : "evidence"}`;
        let response: unknown;
        try {
          response = await post(url, operation.kind === "evidence" ? bytes! : JSON.stringify(payload), signal,
            operation.kind === "evidence" ? { "Content-Type": "application/octet-stream", "X-Language-Evidence": JSON.stringify(payload) } : {});
        } catch (error) {
          // A rejected retry does not prove the earlier attempt failed to commit.
          if (!previous && error instanceof LanguageAdminError && error.confirmedRejection && dependencies.journal.getItem(key()) === record) dependencies.journal.removeItem(key());
          throw error;
        }
        let result: LanguageMutationResult;
        if (operation.kind === "draft") result = draftReceipt(response, payload as unknown as LanguageDraftCommand);
        else if (operation.kind === "evidence") {
          const value = object(response);
          if (Object.entries(payload).some(([key, v]) => value[key] !== v) || value.bytes !== bytes!.byteLength || typeof value.replayed !== "boolean") throw new Error("Invalid evidence receipt");
          result = { kind: "evidence", draftId: payload.draftId as string, replayed: value.replayed, evidence: evidenceMetadata(payload, build.scope) };
        } else {
          const value = object(response), command = payload as unknown as LanguageReleaseCommand;
          const original = languageReleaseState(build, value.result), head = languageReleaseState(build, value.head);
          if (value.requestId !== command.requestId || value.scope !== build.scope || typeof value.replayed !== "boolean" ||
            original.sequence !== command.expectedSequence + 1 || head.sequence < original.sequence ||
            (!value.replayed || head.sequence === original.sequence) && JSON.stringify(head) !== JSON.stringify(original) ||
            command.operation === "activate" && original.release.active?.version !== original.sequence ||
            command.operation === "bundled" && (original.release.active !== null || original.release.fallback !== null) ||
            command.operation === "rollback" && (original.release.active?.sha256 !== command.targetSha256 || original.release.fallback !== null)) throw new Error("Invalid release receipt");
          result = { kind: "release", replayed: value.replayed };
        }
        if (signal.aborted || closed) throw new Error("Cancelled after dispatch");
        dependencies.journal.removeItem(key());
        if (dependencies.journal.getItem(key()) !== null) throw new Error("Receipt cleanup failed");
        return result;
      }, true);
    } catch (error) {
      // Keep the immutable request on any unconfirmed outcome. Never infer rollback from a timeout.
      if (error instanceof LanguageAdminError) throw error;
      throw new LanguageAdminError("The result is unconfirmed. Retry the saved request; do not create a new one.", true);
    } finally { writing = false; }
  }
  return {
    config: clone(config),
    pending,
    async read(query: LanguageDraftQuery) {
      try {
        const safe = decodeLanguageDraftQuery(JSON.stringify(query));
        return await bounded(async signal => projectLanguageDraftRead(await post(config.readUrl, JSON.stringify(safe), signal), safe), false);
      } catch (error) {
        if (error instanceof LanguageAdminError) throw error;
        throw new LanguageAdminError("Saved drafts could not be loaded. No change was made.");
      }
    },
    async state() {
      try { return await bounded(async signal => {
        const value = object(await post(`${config.releaseUrl}/state`, JSON.stringify({ format: "kurdlove.language-release-state.v1", scope: build.scope }), signal));
        if (value.scope !== build.scope) throw new Error("Invalid scope");
        return languageReleaseState(build, value.head);
      }, false); } catch (error) {
        if (error instanceof LanguageAdminError) throw error;
        throw new LanguageAdminError("The current language version could not be loaded.");
      }
    },
    write: (command: Record<string, unknown>) => mutation("draft", { format: LANGUAGE_DRAFT_FORMAT, ...command }),
    upload: (meta: Omit<EvidenceMetadata, "requestId" | "scope">, bytes: Uint8Array) => mutation("evidence", { ...meta, scope: build.scope }, bytes),
    release: (command: Record<string, unknown>) => mutation("release", { format: "kurdlove.language-release-command.v1", scope: build.scope, ...command }),
    retry: (bytes?: Uint8Array) => mutation("draft", null, bytes),
    close() { closed = true; controllers.forEach(controller => controller.abort()); controllers.clear(); },
  };
}
export type LanguageAdminClient = ReturnType<typeof createLanguageAdminClient>;
