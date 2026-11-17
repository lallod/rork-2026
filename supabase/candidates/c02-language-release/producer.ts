import { LANGUAGE_DRAFT_FORMAT, decodeLanguageDraftCommand, type LanguageDraftBase,
  type LanguageDraftChange } from "../../../packages/shared/src/languageDraftContract.ts";
import { LANGUAGE_DRAFT_READ_FORMAT, projectLanguageDraftRead, type LanguageDraftSummary,
  type LanguageDraftRevision } from "../../../packages/shared/src/languageDraftReadContract.ts";
import { LANGUAGE_PACK_FORMAT, decodeLanguagePack, languagePackByteLength, validateLanguagePackBuild,
  type LanguagePackBuild, type LanguagePackPin } from "../../../packages/shared/src/languagePackContract.ts";
import { LANGUAGE_TEMPLATE_RULE_VERSION } from "../../../packages/shared/src/languageTemplateRules.ts";

export class LanguageReleaseError extends Error {
  constructor(public readonly code: "INVALID_REQUEST" | "APPROVAL_REQUIRED" | "STALE_SOURCE" |
    "REVIEW_NOT_READY" | "EVIDENCE_UNAVAILABLE" | "SNAPSHOT_MISMATCH" | "RELEASE_CONFLICT" |
    "IDEMPOTENCY_CONFLICT" | "INVALID_RELEASE" | "NO_CHANGE" | "RELEASE_UNAVAILABLE") {
    super(code); this.name = "LanguageReleaseError";
  }
}
export type SavedLanguageDraft = { draft: LanguageDraftSummary; revision: LanguageDraftRevision;
  cells: LanguageDraftChange[] };
export type ReleaseCatalog = LanguageDraftBase & { appVersion: string; current: boolean;
  entries: Record<string, { source: string; reviewReady: boolean; reviewOnly: boolean; reviewClass?: string }> };
export type LanguagePackageProvenance = { draftId: string; revision: number; snapshotHash: string;
  reviewEvidenceId: string; evidenceHash: string; catalogHash: string; mappingHash: string };
export type PreparedLanguagePackage = { scope: string; body: string; pin: LanguagePackPin;
  provenance: LanguagePackageProvenance };

// All ports belong to a server transaction, not request JSON. No HTTP/deployment adapter is installed.
export type LanguageProducerPorts = {
  loadDraft(draftId: string, revision: number): Promise<SavedLanguageDraft>;
  loadCatalog(base: LanguageDraftBase): Promise<ReleaseCatalog>;
  snapshotDigest(base: LanguageDraftBase, cells: LanguageDraftChange[]): Promise<string>;
  readEvidence(hash: string, maxBytes: number): Promise<Uint8Array | null>;
  sha256(value: string | Uint8Array): Promise<string>;
};
function fail(code: ConstructorParameters<typeof LanguageReleaseError>[0]): never { throw new LanguageReleaseError(code); }
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const hash = (value: string) => /^[a-f0-9]{64}$/.exec(value)?.[0] === value;
const evidenceLimit = 10 * 1024 * 1024;

export async function produceReviewedLanguagePackage(buildInput: LanguagePackBuild,
  selection: { draftId: string; revision: number; version: number }, ports: LanguageProducerPorts,
): Promise<PreparedLanguagePackage> {
  const build = validateLanguagePackBuild(clone(buildInput));
  const target = clone(selection);
  if (!Number.isSafeInteger(target.version) || target.version < 1 || target.version >= Number.MAX_SAFE_INTEGER) fail("INVALID_REQUEST");
  const saved = clone(await ports.loadDraft(target.draftId, target.revision));
  // Reuse the draft wire validators; the complete saved cells are bounded and canonicalized here.
  const decoded = decodeLanguageDraftCommand(JSON.stringify({ format: LANGUAGE_DRAFT_FORMAT,
    requestId: target.draftId, operation: "create", base: saved.draft.base, changes: saved.cells })).command;
  if (decoded.operation !== "create") fail("INVALID_REQUEST");
  const cells = decoded.changes;
  let verified: Extract<ReturnType<typeof projectLanguageDraftRead>, { operation: "read" }> | undefined;
  for (let offset = 0; offset < cells.length; offset += 50) {
    const page = cells.slice(offset, offset + 50), last = page.at(-1)!;
    const previous = offset ? cells[offset - 1] : null;
    const result = projectLanguageDraftRead({ format: LANGUAGE_DRAFT_READ_FORMAT, operation: "read",
      draft: saved.draft, revision: saved.revision, items: page,
      next: offset + 50 < cells.length ? `${last.id}:${last.field}` : null },
    { format: LANGUAGE_DRAFT_READ_FORMAT, operation: "read", draftId: target.draftId,
      revision: target.revision, limit: 50, after: previous ? `${previous.id}:${previous.field}` : null });
    if (result.operation !== "read") fail("INVALID_REQUEST");
    verified = result;
  }
  if (!verified || verified.draft.state !== "approved" || verified.revision.state !== "approved" ||
    verified.draft.revision !== target.revision || !verified.revision.reviewEvidence) fail("APPROVAL_REQUIRED");
  const { draft, revision } = verified;
  const evidence = revision.reviewEvidence!;
  const catalog = clone(await ports.loadCatalog(draft.base));
  if (!draft.sourceCurrent || catalog.current !== true || catalog.locale !== build.locale ||
    draft.base.locale !== build.locale || catalog.appVersion !== build.appVersion ||
    catalog.catalogHash !== build.sourceHash || catalog.catalogHash !== draft.base.catalogHash ||
    catalog.mappingHash !== draft.base.mappingHash) fail("STALE_SOURCE");
  if (await ports.snapshotDigest(draft.base, cells) !== revision.snapshotHash) fail("SNAPSHOT_MISMATCH");
  const messages: Array<{ source: string; value: string }> = [];
  const seen = new Set<string>();
  for (const cell of cells) {
    const entry = Object.hasOwn(catalog.entries, cell.id) ? catalog.entries[cell.id] : undefined;
    if (!entry) fail("REVIEW_NOT_READY");
    if (cell.field === "comment") continue;
    if (!cell.id.startsWith("runtime.") || entry.reviewReady !== true || entry.reviewOnly !== false ||
      !["general", "auth", "safety", "legal", "billing", "deletion"].includes(entry.reviewClass ?? "") ||
      seen.has(entry.source)) fail("REVIEW_NOT_READY");
    seen.add(entry.source); messages.push({ source: entry.source, value: cell.value });
  }
  if (!messages.length) fail("REVIEW_NOT_READY");
  // Retention is mandatory. A submitted hash or a local browser receipt alone is not sufficient.
  const retained = await ports.readEvidence(evidence.review.evidenceHash, evidenceLimit);
  if (!(retained instanceof Uint8Array) || !retained.byteLength || retained.byteLength > evidenceLimit ||
    await ports.sha256(retained) !== evidence.review.evidenceHash) fail("EVIDENCE_UNAVAILABLE");
  messages.sort((a, b) => a.source < b.source ? -1 : a.source > b.source ? 1 : 0);
  const body = JSON.stringify({ format: LANGUAGE_PACK_FORMAT, sourceHash: build.sourceHash,
    appVersion: build.appVersion, templateVersion: LANGUAGE_TEMPLATE_RULE_VERSION, locale: build.locale,
    direction: build.direction, fallbackLocale: build.fallbackLocale, fontId: build.fontId,
    version: target.version, messages });
  const pin = { sha256: await ports.sha256(body), bytes: languagePackByteLength(body), version: target.version };
  if (!hash(pin.sha256)) fail("INVALID_RELEASE");
  decodeLanguagePack(body, build, pin);
  return { scope: build.scope, body, pin, provenance: { draftId: draft.draftId, revision: revision.revision,
    snapshotHash: revision.snapshotHash, reviewEvidenceId: evidence.id, evidenceHash: evidence.review.evidenceHash,
    catalogHash: draft.base.catalogHash, mappingHash: draft.base.mappingHash } };
}
