import { checkedProfileChoiceSource, createProfileChoiceCatalog, previewProfileChoiceProposal, PROFILE_CHOICE_FORMAT } from "./profileChoiceReview";
import { checkedAppContentSource, createAppContentCatalog, previewAppContentProposal, APP_CONTENT_FORMAT } from "./appContentReview";
import { decodeLanguageDraftCommand, LANGUAGE_DRAFT_FORMAT, LANGUAGE_DRAFT_LIMITS, type LanguageDraftBase, type LanguageDraftChange } from "./languageDraftContract";

const FORMAT = "kurdlove.database-text-draft.v1";
type Kind = "profile-choice" | "app-content";
type Comment = { id: string; sourceHash: string; comment: string };
type Entry = { source: string; sourceHash: string; translation: string; reviewOnly: boolean; reviewReady: boolean; reviewClass?: string };
const HASH = /^[a-f0-9]{64}$/;
const encoder = new TextEncoder();
const sha256 = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))),
  byte => byte.toString(16).padStart(2, "0")).join("");
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function invalid(): never { throw new Error("Invalid or stale database-text draft."); }
function record(value: unknown, required?: string[], optional: string[] = []): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) invalid();
  const descriptors = Object.getOwnPropertyDescriptors(value), keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key !== "string" || !descriptors[key].enumerable || !Object.hasOwn(descriptors[key], "value"))
    || required && (required.some(key => !Object.hasOwn(value, key)) || keys.some(key => ![...required, ...optional].includes(key as string)))) invalid();
  return value as Record<string, unknown>;
}
function list(value: unknown, maximum: number): unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > maximum
    || Reflect.ownKeys(value).length !== value.length + 1) invalid();
  for (let i = 0; i < value.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) invalid();
  }
  return value;
}
function text(value: unknown, maximum: number, empty = false): string {
  if (typeof value !== "string" || value.length > maximum || !empty && !value.trim()
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffe\uffff]/.test(value)
    || new TextDecoder().decode(encoder.encode(value)) !== value) invalid();
  return value;
}
function checkedBase(value: unknown): LanguageDraftBase {
  const input = record(value, ["locale", "catalogHash", "mappingHash"]);
  if (!["en-US", "ckb-IQ"].includes(input.locale as string)
    || typeof input.catalogHash !== "string" || !HASH.test(input.catalogHash)
    || typeof input.mappingHash !== "string" || !HASH.test(input.mappingHash)) invalid();
  return { locale: input.locale as string, catalogHash: input.catalogHash, mappingHash: input.mappingHash };
}
function sameBase(a: LanguageDraftBase, b: LanguageDraftBase) {
  return a.locale === b.locale && a.catalogHash === b.catalogHash && a.mappingHash === b.mappingHash;
}

// An offline binding to the existing draft contract, not a registry writer or authorization decision.
export async function createDatabaseTextDraftBinding(input: { profileChoices: unknown | null; appContent: unknown | null }, originalBase: LanguageDraftBase) {
  const priorBase = checkedBase(originalBase);
  const value = record(input, ["profileChoices", "appContent"]);
  // Capture both sources before hashing; one combined mapping cannot stale the other panel's draft.
  const sources = [
    ...(value.profileChoices === null ? [] : [{ kind: "profile-choice" as const, source: checkedProfileChoiceSource(value.profileChoices) }]),
    ...(value.appContent === null ? [] : [{ kind: "app-content" as const, source: checkedAppContentSource(value.appContent) }]),
  ];
  if (!sources.length || sources.some(item => JSON.stringify(item.source.scope) !== JSON.stringify(sources[0].source.scope))) invalid();
  const locale = priorBase.locale as "en-US" | "ckb-IQ";
  const catalogs = await Promise.all(sources.map(async item => ({ ...item, catalog: item.kind === "profile-choice"
    ? await createProfileChoiceCatalog(item.source, locale) : await createAppContentCatalog(item.source, locale) })));
  const sourceFingerprints = catalogs.map(item => ({ kind: item.kind, sourceFingerprint: item.catalog.sourceFingerprint }));
  const rows = (await Promise.all(catalogs.map(async ({ kind, catalog }) => Promise.all(catalog.rows.map(async row => ({
    id: `dynamic.${await sha256(JSON.stringify([FORMAT, kind, catalog.sourceScope, row.id]))}`,
    kind, sourceId: row.id, sourceHash: row.sourceHash, source: row.source,
  })))))).flat();
  const base: LanguageDraftBase = { ...priorBase, mappingHash: await sha256(JSON.stringify({
    format: FORMAT, priorBase, sourceFingerprints, rows,
  })) };
  const bySourceId = new Map(rows.map(row => [row.sourceId, row]));
  const byDraftId = new Map(rows.map(row => [row.id, row]));
  if (bySourceId.size !== rows.length || byDraftId.size !== rows.length) invalid();
  const extension = Object.fromEntries(rows.map(row => [row.id, { source: row.source, sourceHash: row.sourceHash,
    translation: "", reviewOnly: true, reviewReady: false } satisfies Entry]));
  const preview = (kind: Kind, proposal: unknown) => {
    const selected = catalogs.find(item => item.kind === kind);
    if (!selected) invalid();
    return kind === "profile-choice" ? previewProfileChoiceProposal(selected.source, proposal) : previewAppContentProposal(selected.source, proposal);
  };
  const validateCells = (cells: LanguageDraftChange[]) => decodeLanguageDraftCommand(JSON.stringify({
    format: LANGUAGE_DRAFT_FORMAT, requestId: "00000000-0000-4000-8000-000000000001", operation: "create", base, changes: cells,
  })).command as Extract<ReturnType<typeof decodeLanguageDraftCommand>["command"], { operation: "create" }>;

  async function prepare(kind: Kind, proposal: unknown, rawComments: unknown = []) {
    const seen = new Set<string>();
    const comments: Comment[] = list(rawComments, LANGUAGE_DRAFT_LIMITS.changes).map(value => {
      const comment = record(value, ["id", "sourceHash", "comment"]), row = bySourceId.get(comment.id as string);
      if (!row || row.kind !== kind || seen.has(row.id) || comment.sourceHash !== row.sourceHash) invalid();
      seen.add(row.id);
      return { id: row.sourceId, sourceHash: row.sourceHash, comment: text(comment.comment, LANGUAGE_DRAFT_LIMITS.comment, true) };
    });
    // Existing domain validation captures and validates proposal data before its first await.
    const reviewed = await preview(kind, proposal);
    if (reviewed.locale !== locale) invalid();
    const changes: LanguageDraftChange[] = reviewed.rows.flatMap(row => row.translation === null ? [] : [{
      id: bySourceId.get(row.id)!.id, field: "translation" as const, value: row.translation,
    }]);
    changes.push(...comments.map(comment => ({ id: bySourceId.get(comment.id)!.id, field: "comment" as const, value: comment.comment })));
    // Empty/oversized writes are rejected, never truncated or silently split into partial saves.
    return { base: copy(base), changes: validateCells(changes).changes };
  }

  async function restore(savedBase: unknown, rawCells: unknown) {
    if (!sameBase(checkedBase(savedBase), base)) invalid();
    const cells = list(rawCells, LANGUAGE_DRAFT_LIMITS.changes).map(value => {
      const cell = record(value, ["id", "field", "value"]);
      if (typeof cell.id !== "string" || !byDraftId.has(cell.id) || !["translation", "comment"].includes(cell.field as string)) invalid();
      return { id: cell.id, field: cell.field as "translation" | "comment",
        value: text(cell.value, cell.field === "comment" ? LANGUAGE_DRAFT_LIMITS.comment : LANGUAGE_DRAFT_LIMITS.text, cell.field === "comment") };
    });
    // Empty revisions are possible after reverting the last comment to its baseline.
    if (cells.length) validateCells(cells);
    const restored = await Promise.all(catalogs.map(async ({ kind, catalog }) => {
      const selected = cells.filter(cell => byDraftId.get(cell.id)!.kind === kind);
      const proposal = { format: kind === "profile-choice" ? PROFILE_CHOICE_FORMAT : APP_CONTENT_FORMAT,
        sourceFingerprint: catalog.sourceFingerprint, locale,
        changes: selected.filter(cell => cell.field === "translation").map(cell => {
          const row = byDraftId.get(cell.id)!; return { id: row.sourceId, sourceHash: row.sourceHash, translation: cell.value };
        }) };
      const comments = selected.filter(cell => cell.field === "comment").map(cell => {
        const row = byDraftId.get(cell.id)!; return { id: row.sourceId, sourceHash: row.sourceHash, comment: cell.value };
      });
      return { kind, proposal, comments, preview: await preview(kind, proposal) };
    }));
    return { restored, approval: "not-granted" as const, activation: "not-requested" as const };
  }

  function composeCatalog(existing: { base: LanguageDraftBase; entries: Record<string, Entry> }) {
    const value = record(existing, ["base", "entries"]);
    if (!sameBase(checkedBase(value.base), priorBase)) invalid();
    const entries = record(value.entries), preserved: Record<string, Entry> = {};
    if (Object.keys(entries).length > 50000) invalid();
    let bytes = 0;
    for (const [id, raw] of Object.entries(entries)) {
      if (!/^(runtime|dynamic|resource)\.[a-f0-9]{64}$/.test(id) || Object.hasOwn(extension, id)) invalid();
      const entry = record(raw, ["source", "sourceHash", "translation", "reviewOnly", "reviewReady"], ["reviewClass"]);
      if (typeof entry.sourceHash !== "string" || !HASH.test(entry.sourceHash)
        || typeof entry.reviewOnly !== "boolean" || typeof entry.reviewReady !== "boolean"
        || entry.reviewClass !== undefined && !["general", "auth", "safety", "legal", "billing", "deletion"].includes(entry.reviewClass as string)) invalid();
      preserved[id] = { source: text(entry.source, LANGUAGE_DRAFT_LIMITS.text, true), sourceHash: entry.sourceHash,
        translation: text(entry.translation, LANGUAGE_DRAFT_LIMITS.text, true), reviewOnly: entry.reviewOnly, reviewReady: entry.reviewReady,
        ...(entry.reviewClass === undefined ? {} : { reviewClass: entry.reviewClass as string }) };
      bytes += encoder.encode(JSON.stringify([id, preserved[id]])).byteLength;
      if (bytes > 16 * 1024 * 1024) invalid();
    }
    const combined = { ...preserved, ...copy(extension) };
    if (encoder.encode(JSON.stringify(combined)).byteLength > 16 * 1024 * 1024) invalid();
    return { ...copy(base), entries: combined, draftEnabled: false as const, localCandidateOnly: true as const };
  }

  return { format: FORMAT, sourceFingerprints: copy(sourceFingerprints), sourceScope: copy(catalogs[0].catalog.sourceScope),
    base: copy(base), priorBase: copy(priorBase), mappings: copy(rows),
    prepare, restore, composeCatalog,
    boundary: "Local draft preparation and readback only. Compose with the existing catalog; never replace its dictionary entries. Source snapshots are not live authority. Dynamic cells stay review-only and cannot be submitted, approved or activated by the existing runtime path." };
}
