import { LanguageDraftContractError, parseLanguageReview, type LanguageDraftBase, type LanguageDraftChange,
  type LanguageDraftStatus, type LanguageReviewInput } from "./languageDraftContract.ts";

export const LANGUAGE_DRAFT_READ_FORMAT = "kurdlove.language-draft-read.v1";
export const LANGUAGE_DRAFT_READ_LIMITS = Object.freeze({ requestBytes: 8192, page: 50, responseBytes: 16 * 1024 * 1024 });
type Envelope = { format: typeof LANGUAGE_DRAFT_READ_FORMAT; limit: number };
export type LanguageDraftQuery = Envelope & (
  | { operation: "list"; locale: string; state: LanguageDraftStatus | "all"; after: string | null }
  | { operation: "read"; draftId: string; revision: number | null; after: string | null }
  | { operation: "history"; draftId: string; before: number | null }
);
export type LanguageDraftSummary = {
  draftId: string; base: LanguageDraftBase; revision: number; state: LanguageDraftStatus;
  snapshotHash: string; createdAt: string; updatedAt: string; sourceCurrent: boolean;
};
export type LanguageDraftRevision = {
  revision: number; state: LanguageDraftStatus; snapshotHash: string; actorId: string;
  reason: string | null; createdAt: string;
  reviewEvidenceId?: string;
  reviewEvidence?: { id: string; reviewedRevision: number; recordedRevision: number;
    snapshotHash: string; recordedBy: string; review: LanguageReviewInput };
};
type ResultEnvelope = { format: typeof LANGUAGE_DRAFT_READ_FORMAT };
export type LanguageDraftReadResult = ResultEnvelope & (
  | { operation: "list"; items: LanguageDraftSummary[]; next: string | null }
  | { operation: "history"; draft: LanguageDraftSummary; items: LanguageDraftRevision[]; next: number | null }
  | { operation: "read"; draft: LanguageDraftSummary; revision: LanguageDraftRevision; items: LanguageDraftChange[]; next: string | null }
);

function invalid(): never { throw new LanguageDraftContractError("INVALID_REQUEST"); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function exact(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).length !== keys.length || Object.keys(value).some(key => !keys.includes(key))) invalid();
}
function token(value: unknown, pattern: RegExp): string {
  if (typeof value !== "string" || pattern.exec(value)?.[0] !== value) invalid();
  return value;
}
const uuid = (value: unknown) => token(value, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const hash = (value: unknown) => token(value, /^[0-9a-f]{64}$/);
const cellKey = (value: unknown) => token(value, /^(runtime|dynamic|resource)\.[0-9a-f]{64}:(translation|comment)$/);
function revision(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1 || (value as number) >= Number.MAX_SAFE_INTEGER) invalid();
  return value as number;
}
function locale(value: unknown): string {
  if (typeof value !== "string" || value.length > 64) invalid();
  try { if (Intl.getCanonicalLocales(value)[0] !== value) invalid(); } catch { invalid(); }
  return value;
}
function state(value: unknown): LanguageDraftStatus {
  if (value !== "draft" && value !== "submitted" && value !== "approved" && value !== "archived") invalid();
  return value;
}
function text(value: unknown, max: number): string {
  if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(value)) invalid();
  for (let n = 0; n < value.length; n += 1) {
    const unit = value.charCodeAt(n);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++n); if (!(next >= 0xdc00 && next <= 0xdfff)) invalid();
    } else if (unit >= 0xdc00 && unit <= 0xdfff) invalid();
  }
  return value;
}
function date(value: unknown): string {
  const result = token(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/);
  if (!Number.isFinite(Date.parse(result))) invalid();
  return result;
}

export function decodeLanguageDraftQuery(json: string): LanguageDraftQuery {
  if (typeof json !== "string") invalid();
  if (json.length > LANGUAGE_DRAFT_READ_LIMITS.requestBytes || new TextEncoder().encode(json).byteLength > LANGUAGE_DRAFT_READ_LIMITS.requestBytes) {
    throw new LanguageDraftContractError("REQUEST_TOO_LARGE");
  }
  let value: Record<string, unknown>;
  try { value = object(JSON.parse(json)); } catch { invalid(); }
  if (value.format !== LANGUAGE_DRAFT_READ_FORMAT) invalid();
  const limit = revision(value.limit); if (limit > LANGUAGE_DRAFT_READ_LIMITS.page) invalid();
  const envelope: Envelope = { format: LANGUAGE_DRAFT_READ_FORMAT, limit };
  const common = ["format", "operation", "limit"];
  if (value.operation === "list") {
    exact(value, [...common, "locale", "state", "after"]);
    return { ...envelope, operation: "list", locale: locale(value.locale),
      state: value.state === "all" ? "all" : state(value.state), after: value.after === null ? null : uuid(value.after) };
  }
  const draftId = uuid(value.draftId);
  if (value.operation === "history") {
    exact(value, [...common, "draftId", "before"]);
    return { ...envelope, operation: "history", draftId, before: value.before === null ? null : revision(value.before) };
  }
  if (value.operation !== "read") invalid();
  exact(value, [...common, "draftId", "revision", "after"]);
  const selected = value.revision === null ? null : revision(value.revision);
  const after = value.after === null ? null : cellKey(value.after);
  if (after !== null && selected === null) invalid();
  return { ...envelope, operation: "read", draftId, revision: selected, after };
}

function summary(value: unknown): LanguageDraftSummary {
  const row = object(value), base = object(row.base);
  if (typeof row.sourceCurrent !== "boolean") invalid();
  return { draftId: uuid(row.draftId), base: { locale: locale(base.locale), catalogHash: hash(base.catalogHash), mappingHash: hash(base.mappingHash) },
    revision: revision(row.revision), state: state(row.state), snapshotHash: hash(row.snapshotHash),
    createdAt: date(row.createdAt), updatedAt: date(row.updatedAt), sourceCurrent: row.sourceCurrent };
}
function revisionRow(value: unknown, head: LanguageDraftSummary, includeReview = false): LanguageDraftRevision {
  const row = object(value);
  const result: LanguageDraftRevision = { revision: revision(row.revision), state: state(row.state), snapshotHash: hash(row.snapshotHash),
    actorId: uuid(row.actorId), reason: row.reason === null ? null : text(row.reason, 1000), createdAt: date(row.createdAt) };
  if (result.revision > head.revision || (result.revision === head.revision &&
    (result.state !== head.state || result.snapshotHash !== head.snapshotHash || result.createdAt !== head.updatedAt))) invalid();
  if (row.reviewEvidenceId !== null && row.reviewEvidenceId !== undefined) result.reviewEvidenceId = uuid(row.reviewEvidenceId);
  if (result.reviewEvidenceId && result.state !== "submitted" && result.state !== "approved") invalid();
  if (result.state === "approved" && !result.reviewEvidenceId) invalid();
  if (includeReview && row.reviewEvidence !== null && row.reviewEvidence !== undefined) {
    const evidence = object(row.reviewEvidence);
    const proof = { id: uuid(evidence.id), reviewedRevision: revision(evidence.reviewedRevision),
      recordedRevision: revision(evidence.recordedRevision), snapshotHash: hash(evidence.snapshotHash),
      recordedBy: uuid(evidence.recordedBy), review: parseLanguageReview(evidence.review) };
    if (proof.id !== result.reviewEvidenceId || proof.snapshotHash !== result.snapshotHash ||
      proof.recordedRevision !== proof.reviewedRevision + 1 ||
      (result.state !== "submitted" && result.state !== "approved") ||
      (result.state === "submitted" && proof.recordedBy !== result.actorId) ||
      proof.recordedRevision !== result.revision - (result.state === "approved" ? 1 : 0)) invalid();
    result.reviewEvidence = proof;
  }
  if (includeReview && result.reviewEvidenceId && !result.reviewEvidence) invalid();
  return result;
}

// Explicit projection prevents accidental raw SQL/catalog/private fields from reaching a client.
export function projectLanguageDraftRead(value: unknown, query: LanguageDraftQuery): LanguageDraftReadResult {
  const row = object(value);
  if (row.format !== LANGUAGE_DRAFT_READ_FORMAT || row.operation !== query.operation ||
    !Array.isArray(row.items) || row.items.length > query.limit) invalid();
  const envelope: ResultEnvelope = { format: LANGUAGE_DRAFT_READ_FORMAT };
  if (query.operation === "list") {
    const items = row.items.map(summary);
    if (new Set(items.map(item => item.draftId)).size !== items.length || items.some(item =>
      item.base.locale !== query.locale || (query.state !== "all" && item.state !== query.state) || item.draftId === query.after)) invalid();
    const next = row.next === null ? null : uuid(row.next);
    if (next !== null && (items.length !== query.limit || next !== items.at(-1)?.draftId)) invalid();
    return { ...envelope, operation: "list", items, next };
  }
  const draft = summary(row.draft);
  if (draft.draftId !== query.draftId) invalid();
  if (query.operation === "history") {
    const items = row.items.map(item => revisionRow(item, draft));
    if (items.some((item, n) => item.revision >= (n ? items[n - 1].revision : query.before ?? draft.revision + 1))) invalid();
    const next = row.next === null ? null : revision(row.next);
    if (next !== null && (items.length !== query.limit || next !== items.at(-1)?.revision || next === 1)) invalid();
    return { ...envelope, operation: "history", draft, items, next };
  }
  const selected = revisionRow(row.revision, draft, true);
  if (selected.revision !== (query.revision ?? draft.revision)) invalid();
  let previous = query.after ?? "";
  const items: LanguageDraftChange[] = row.items.map(raw => {
    const item = object(raw), key = cellKey(`${item.id}:${item.field}`);
    if (key <= previous) invalid(); previous = key;
    const field = item.field; if (field !== "translation" && field !== "comment") invalid();
    const value = text(item.value, field === "translation" ? 32767 : 2000);
    if (field === "translation" && !value.trim()) invalid();
    return { id: key.split(":")[0], field, value };
  });
  const next = row.next === null ? null : cellKey(row.next);
  if (next !== null && (items.length !== query.limit || next !== previous)) invalid();
  return { ...envelope, operation: "read", draft, revision: selected, items, next };
}
