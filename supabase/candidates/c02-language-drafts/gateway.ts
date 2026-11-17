import { decodeLanguageDraftCommand, LANGUAGE_DRAFT_LIMITS, LanguageDraftContractError,
  type LanguageDraftCommand } from "../../../packages/shared/src/languageDraftContract.ts";

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };
type Access = { status: 401 | 403 } | { execute: (command: LanguageDraftCommand) => Promise<RpcResult> };
type Dependencies = { authorize: (request: Request) => Promise<Access> };
export class InputError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
const statuses: Record<string, number> = {
  INVALID_REQUEST: 400, UNAUTHORIZED: 401, FORBIDDEN: 403, DRAFT_NOT_FOUND: 404,
  IDEMPOTENCY_CONFLICT: 409, REVISION_CONFLICT: 409, REVISION_LIMIT: 409, STALE_CATALOG: 409,
  INVALID_TRANSITION: 409, REQUEST_TOO_LARGE: 413, REVIEW_NOT_READY: 422,
  UNKNOWN_TEXT_ID: 422, PARAMETER_MISMATCH: 422, INVALID_CATALOG: 422, NO_CHANGES: 422,
  RATE_LIMITED: 429, DRAFT_UNAVAILABLE: 503,
  REVIEW_SNAPSHOT_CONFLICT: 409, REVIEW_EVIDENCE_INVALID: 422,
};
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

export async function boundedBody(request: Request, maxBytes = LANGUAGE_DRAFT_LIMITS.requestBytes): Promise<string> {
  const length = request.headers.get("Content-Length");
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBytes)) {
    throw new InputError(413, "REQUEST_TOO_LARGE");
  }
  if (!request.body) throw new InputError(400, "INVALID_REQUEST");
  const reader = request.body.getReader();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectStop: (error: Error) => void = () => {};
  const stopped = new Promise<never>((_, reject) => { rejectStop = reject; });
  const cancel = () => { rejectStop(new InputError(499, "REQUEST_CANCELLED")); void reader.cancel().catch(() => {}); };
  request.signal.addEventListener("abort", cancel, { once: true });
  timer = setTimeout(() => {
    rejectStop(new InputError(408, "REQUEST_TIMEOUT")); void reader.cancel().catch(() => {});
  }, 15000);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  const parts: string[] = [];
  try {
    if (request.signal.aborted) throw new InputError(499, "REQUEST_CANCELLED");
    while (true) {
      const { value, done } = await Promise.race([reader.read(), stopped]);
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new InputError(413, "REQUEST_TOO_LARGE");
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return parts.join("");
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError(400, "INVALID_REQUEST");
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener("abort", cancel);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function safeReceipt(value: unknown, command: LanguageDraftCommand) {
  const requestId = command.requestId;
  const obj = (item: unknown): Record<string, unknown> => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid receipt");
    return item as Record<string, unknown>;
  };
  const token = (item: unknown, size: number, pattern: RegExp) => {
    if (typeof item !== "string" || item.length !== size || !pattern.test(item)) throw new Error("Invalid receipt");
    return item;
  };
  const uuid = (item: unknown) => token(item, 36, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const hash = (item: unknown) => token(item, 64, /^[0-9a-f]{64}$/);
  const revision = (item: unknown) => {
    if (!Number.isSafeInteger(item) || (item as number) < 1 || (item as number) >= Number.MAX_SAFE_INTEGER) throw new Error("Invalid receipt");
    return item as number;
  };
  const state = (item: unknown) => {
    if (item !== "draft" && item !== "submitted" && item !== "approved" && item !== "archived") throw new Error("Invalid receipt");
    return item;
  };
  const receipt = obj(value), result = obj(receipt.result), head = obj(receipt.head);
  if (receipt.requestId !== requestId || typeof receipt.replayed !== "boolean" ||
    typeof result.operation !== "string" || result.operation !== command.operation ||
    !["create", "edit", "submit", "record-review", "approve", "reopen", "archive"].includes(result.operation) || typeof result.committedAt !== "string" ||
    result.committedAt.length > 40 || !Number.isFinite(Date.parse(result.committedAt))) throw new Error("Invalid receipt");
  const originalRequestId = uuid(receipt.originalRequestId);
  if (!receipt.replayed && originalRequestId !== requestId) throw new Error("Invalid receipt");
  if (command.operation !== "create" && result.draftId !== command.draftId) throw new Error("Invalid receipt");
  const headRevision = revision(head.revision), resultRevision = revision(result.revision);
  const expectedState = command.operation === "archive" ? "archived" : command.operation === "approve" ? "approved"
    : command.operation === "submit" || command.operation === "record-review" ? "submitted" : "draft";
  const hasReview = command.operation === "record-review" || command.operation === "approve";
  const reviewEvidenceId = hasReview ? uuid(result.reviewEvidenceId) : undefined;
  if ((!hasReview && result.reviewEvidenceId !== undefined) ||
    (command.operation === "approve" && reviewEvidenceId !== command.reviewEvidenceId) ||
    (command.operation === "record-review" && result.snapshotHash !== command.snapshotHash)) throw new Error("Invalid receipt");
  if (headRevision < resultRevision || resultRevision !== (command.operation === "create" ? 1 : command.expectedRevision + 1) ||
    result.state !== expectedState ||
    (headRevision === resultRevision && head.state !== result.state) ||
    (result.state === "archived" && (head.state !== "archived" || headRevision !== resultRevision))) throw new Error("Invalid receipt");
  return { requestId, originalRequestId, replayed: receipt.replayed,
    result: { draftId: uuid(result.draftId), revision: resultRevision, state: state(result.state),
      snapshotHash: hash(result.snapshotHash), committedAt: result.committedAt, auditId: uuid(result.auditId),
      operation: result.operation, intentHash: hash(result.intentHash), ...(reviewEvidenceId ? { reviewEvidenceId } : {}) },
    head: { revision: headRevision, state: state(head.state) } };
}

export function createLanguageDraftHandler(dependencies: Dependencies) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    try {
      const access = await dependencies.authorize(request);
      if ("status" in access) return json({ error: access.status === 401 ? "UNAUTHORIZED" : "FORBIDDEN" }, access.status);
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("Content-Type") || "")) {
        return json({ error: "UNSUPPORTED_MEDIA_TYPE" }, 415);
      }
      const { command } = decodeLanguageDraftCommand(await boundedBody(request));
      if (request.signal.aborted) return json({ error: "REQUEST_CANCELLED" }, 499);
      const { data, error } = await access.execute(command);
      if (error) {
        const status = statuses[error.message || ""];
        if (status && error.code === `PT${status}`) return json({ error: error.message }, status);
        return json({ error: "DRAFT_UNAVAILABLE" }, 503);
      }
      return json(safeReceipt(data, command));
    } catch (error) {
      if (error instanceof InputError) return json({ error: error.code }, error.status);
      if (error instanceof LanguageDraftContractError) return json({ error: error.code }, error.code === "REQUEST_TOO_LARGE" ? 413 : 400);
      return json({ error: "DRAFT_UNAVAILABLE" }, 503);
    }
  };
}
