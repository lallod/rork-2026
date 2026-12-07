import { LANGUAGE_DRAFT_READ_FORMAT, type LanguageDraftReadResult } from "../../../../packages/shared/src/languageDraftReadContract";
import { decodeLanguageDraftCommand, type LanguageDraftChange } from "../../../../packages/shared/src/languageDraftContract";
import type { LanguageAdminClient } from "./languageAdminClient";
import type { WorkbookReview } from "./languageImportTypes";
export type SavedLanguageDraft = Extract<LanguageDraftReadResult, { operation: "read" }>;

export function proposalDraftChanges(proposal: WorkbookReview): LanguageDraftChange[] {
  if (!proposal.valid || proposal.issues.length || proposal.issueCount || !proposal.changes.length) throw new Error("A valid changed workbook is required.");
  return proposal.changes.map(change => {
    if (!["Translation", "Proposed translation", "Translator comment"].includes(change.field)) throw new Error("Unknown workbook field.");
    return { id: change.id, field: change.field === "Translator comment" ? "comment" : "translation", value: change.after };
  });
}
export function draftMatchesProposal(client: LanguageAdminClient, saved: SavedLanguageDraft | null, proposal: WorkbookReview): boolean {
  if (!saved || !saved.draft.sourceCurrent || saved.revision.revision !== saved.draft.revision ||
    Object.entries(client.config.base).some(([key, value]) => saved.draft.base[key as keyof typeof saved.draft.base] !== value) ||
    ({ ckb: "ckb-IQ", en: "en-US" } as Record<string, string>)[proposal.locale] !== saved.draft.base.locale) return false;
  try {
    const expected = proposalDraftChanges(proposal);
    const normalize = (cells: LanguageDraftChange[]) => JSON.stringify([...cells].sort((a, b) => `${a.id}:${a.field}`.localeCompare(`${b.id}:${b.field}`)));
    return normalize(expected) === normalize(saved.items);
  } catch { return false; }
}
export async function loadSavedLanguageDraft(client: LanguageAdminClient, draftId: string, current: () => boolean): Promise<SavedLanguageDraft> {
  let saved: SavedLanguageDraft | null = null, after: string | null = null, bytes = 0;
  const keys = new Set<string>();
  do {
    if (!current()) throw new Error("Selection changed.");
    const response: LanguageDraftReadResult = await client.read({ format: LANGUAGE_DRAFT_READ_FORMAT, operation: "read", draftId,
      revision: saved?.revision.revision ?? null, after, limit: 50 });
    if (!current()) throw new Error("Selection changed.");
    if (response.operation !== "read" || response.revision.revision !== response.draft.revision ||
      saved && (JSON.stringify(saved.draft) !== JSON.stringify(response.draft) || JSON.stringify(saved.revision) !== JSON.stringify(response.revision))) throw new Error("The draft changed while loading. Load it again.");
    bytes += new TextEncoder().encode(JSON.stringify(response.items)).byteLength;
    if (bytes > 16 * 1024 * 1024 || keys.size + response.items.length > 10000) throw new Error("The draft exceeds the review limit.");
    for (const cell of response.items) {
      const key = `${cell.id}:${cell.field}`;
      if (keys.has(key)) throw new Error("The saved draft repeats a cell.");
      keys.add(key);
    }
    saved = saved ? { ...response, items: [...saved.items, ...response.items] } : response;
    if (response.next !== null && (response.next === after || !response.items.length)) throw new Error("Invalid continuation.");
    after = response.next;
  } while (after !== null);
  if (!saved) throw new Error("Draft unavailable.");
  // Also validate the complete cell set against the same write contract used by the server.
  // Reverting the final comment can leave a valid saved revision with no changed cells.
  if (saved.items.length) decodeLanguageDraftCommand(JSON.stringify({ format: "kurdlove.language-draft.v1", operation: "create",
    requestId: "00000000-0000-4000-8000-000000000001", base: saved.draft.base, changes: saved.items }));
  return saved;
}
