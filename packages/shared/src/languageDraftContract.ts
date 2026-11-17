// C02 wire contract only. No endpoint, authorization, database writes or activation.
export const LANGUAGE_DRAFT_FORMAT = "kurdlove.language-draft.v1";
export const LANGUAGE_DRAFT_LIMITS = Object.freeze({
  requestBytes: 4 * 1024 * 1024,
  changes: 10000,
  text: 32767,
  comment: 2000,
  reason: 1000,
});

export type LanguageDraftStatus = "draft" | "submitted" | "approved" | "archived";
export type LanguageDraftOperation = "create" | "edit" | "submit" | "record-review" | "approve" | "reopen" | "archive";
export type LanguageDraftBase = { locale: string; catalogHash: string; mappingHash: string };
export type LanguageDraftChange = { id: string; field: "translation" | "comment"; value: string };
export type LanguageReviewInput = {
  kind: "self-review" | "external-review";
  reviewer: string;
  evidenceHash: string;
  reviewedAt: string;
  confirmations: { linguistic: true; context: true; critical: true };
};
type Envelope = { format: typeof LANGUAGE_DRAFT_FORMAT; requestId: string };
type ExistingDraft = { draftId: string; expectedRevision: number };
export type LanguageDraftCommand = Envelope & (
  | { operation: "create"; base: LanguageDraftBase; changes: LanguageDraftChange[] }
  | ({ operation: "edit"; base: LanguageDraftBase; changes: LanguageDraftChange[] } & ExistingDraft)
  | ({ operation: "submit" } & ExistingDraft)
  | ({ operation: "record-review"; snapshotHash: string; review: LanguageReviewInput } & ExistingDraft)
  | ({ operation: "approve"; reviewEvidenceId: string } & ExistingDraft)
  | ({ operation: "reopen" | "archive"; reason: string } & ExistingDraft)
);

export class LanguageDraftContractError extends Error {
  constructor(public readonly code: "INVALID_REQUEST" | "REQUEST_TOO_LARGE" | "INVALID_TRANSITION") {
    super(code);
    this.name = "LanguageDraftContractError";
  }
}

function invalid(): never { throw new LanguageDraftContractError("INVALID_REQUEST"); }
function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const actual = Object.keys(value);
  if (actual.length !== keys.length || actual.some(key => !keys.includes(key))) invalid();
}
function identifier(value: unknown, pattern: RegExp): string {
  if (typeof value !== "string" || pattern.exec(value)?.[0] !== value) invalid();
  return value;
}
const uuid = (value: unknown) => identifier(value, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const hash = (value: unknown) => identifier(value, /^[0-9a-f]{64}$/);

function text(value: unknown, max: number, allowEmpty = false): string {
  if (typeof value !== "string" || value.length > max || (!allowEmpty && !value.trim()) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(value)) invalid();
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++index);
      if (!(next >= 0xdc00 && next <= 0xdfff)) invalid();
    } else if (code >= 0xdc00 && code <= 0xdfff) invalid();
  }
  // Preserve Sorani shaping characters and exact translator text. Do not trim or normalize it.
  return value;
}

function base(value: unknown): LanguageDraftBase {
  const record = object(value);
  exactKeys(record, ["locale", "catalogHash", "mappingHash"]);
  const locale = text(record.locale, 64);
  try { if (Intl.getCanonicalLocales(locale)[0] !== locale) invalid(); }
  catch { invalid(); }
  return { locale, catalogHash: hash(record.catalogHash), mappingHash: hash(record.mappingHash) };
}

// This records the administrator's attestation, not cryptographic verification of an external signature.
export function parseLanguageReview(value: unknown): LanguageReviewInput {
  const record = object(value);
  exactKeys(record, ["kind", "reviewer", "evidenceHash", "reviewedAt", "confirmations"]);
  if (record.kind !== "self-review" && record.kind !== "external-review") invalid();
  const reviewedAt = identifier(record.reviewedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  if (!Number.isFinite(Date.parse(reviewedAt)) || new Date(reviewedAt).toISOString() !== reviewedAt) invalid();
  const confirmations = object(record.confirmations);
  exactKeys(confirmations, ["linguistic", "context", "critical"]);
  if (confirmations.linguistic !== true || confirmations.context !== true || confirmations.critical !== true) invalid();
  return { kind: record.kind, reviewer: text(record.reviewer, 200), evidenceHash: hash(record.evidenceHash),
    reviewedAt, confirmations: { linguistic: true, context: true, critical: true } };
}

function changes(value: unknown): LanguageDraftChange[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > LANGUAGE_DRAFT_LIMITS.changes) invalid();
  const seen = new Set<string>();
  const result = value.map((raw): LanguageDraftChange => {
    const item = object(raw);
    exactKeys(item, ["id", "field", "value"]);
    const id = identifier(item.id, /^(runtime|dynamic|resource)\.[0-9a-f]{64}$/);
    if (item.field !== "translation" && item.field !== "comment") invalid();
    const field = item.field;
    const key = `${id}:${field}`;
    if (seen.has(key)) invalid();
    seen.add(key);
    return { id, field, value: text(item.value,
      field === "comment" ? LANGUAGE_DRAFT_LIMITS.comment : LANGUAGE_DRAFT_LIMITS.text, field === "comment") };
  });
  // ASCII identity order is stable across browser/server locales; workbook row order is irrelevant.
  return result.sort((a, b) => {
    const left = `${a.id}:${a.field}`;
    const right = `${b.id}:${b.field}`;
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

export function decodeLanguageDraftCommand(json: string): {
  command: LanguageDraftCommand;
  canonicalPayload: string;
} {
  if (typeof json !== "string") invalid();
  if (json.length > LANGUAGE_DRAFT_LIMITS.requestBytes ||
    new TextEncoder().encode(json).byteLength > LANGUAGE_DRAFT_LIMITS.requestBytes) {
    throw new LanguageDraftContractError("REQUEST_TOO_LARGE");
  }
  let value: Record<string, unknown>;
  try { value = object(JSON.parse(json)); }
  catch { invalid(); }
  if (value.format !== LANGUAGE_DRAFT_FORMAT) invalid();
  const envelope: Envelope = { format: LANGUAGE_DRAFT_FORMAT, requestId: uuid(value.requestId) };
  const common = ["format", "requestId", "operation"];
  let command: LanguageDraftCommand;
  if (value.operation === "create") {
    exactKeys(value, [...common, "base", "changes"]);
    command = { ...envelope, operation: "create", base: base(value.base), changes: changes(value.changes) };
  } else {
    const draftId = uuid(value.draftId);
    if (!Number.isSafeInteger(value.expectedRevision) || (value.expectedRevision as number) < 1 ||
      (value.expectedRevision as number) >= Number.MAX_SAFE_INTEGER) invalid();
    const existing = { draftId, expectedRevision: value.expectedRevision as number };
    switch (value.operation) {
      case "edit":
        exactKeys(value, [...common, "draftId", "expectedRevision", "base", "changes"]);
        command = { ...envelope, operation: "edit", ...existing, base: base(value.base), changes: changes(value.changes) };
        break;
      case "submit":
        exactKeys(value, [...common, "draftId", "expectedRevision"]);
        command = { ...envelope, operation: "submit", ...existing };
        break;
      case "record-review":
        exactKeys(value, [...common, "draftId", "expectedRevision", "snapshotHash", "review"]);
        command = { ...envelope, operation: "record-review", ...existing,
          snapshotHash: hash(value.snapshotHash), review: parseLanguageReview(value.review) };
        break;
      case "approve":
        exactKeys(value, [...common, "draftId", "expectedRevision", "reviewEvidenceId"]);
        command = { ...envelope, operation: "approve", ...existing, reviewEvidenceId: uuid(value.reviewEvidenceId) };
        break;
      case "reopen":
      case "archive":
        exactKeys(value, [...common, "draftId", "expectedRevision", "reason"]);
        command = { ...envelope, operation: value.operation, ...existing, reason: text(value.reason, LANGUAGE_DRAFT_LIMITS.reason) };
        break;
      default: invalid();
    }
  }
  // The server hashes this payload independently. requestId belongs to the actor-scoped receipt key.
  const { requestId: _requestId, ...payload } = command;
  return { command, canonicalPayload: JSON.stringify(payload) };
}

// State transition only, not an authorization or approval decision. Server gates remain mandatory.
export function languageDraftTransition(
  current: LanguageDraftStatus | null,
  operation: LanguageDraftOperation,
): LanguageDraftStatus {
  if (current === null && operation === "create") return "draft";
  if (current === "draft" && operation === "edit") return "draft";
  if (current === "draft" && operation === "submit") return "submitted";
  if (current === "submitted" && operation === "record-review") return "submitted";
  if (current === "submitted" && operation === "approve") return "approved";
  if ((current === "submitted" || current === "approved") && operation === "reopen") return "draft";
  if ((current === "draft" || current === "submitted" || current === "approved") && operation === "archive") return "archived";
  throw new LanguageDraftContractError("INVALID_TRANSITION");
}
