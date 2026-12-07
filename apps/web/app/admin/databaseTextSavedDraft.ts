import type { createDatabaseTextDraftBinding } from "../../../../packages/shared/src/databaseTextDraft";
import type { LanguageDraftBase } from "../../../../packages/shared/src/languageDraftContract";
import type { LanguageAdminClient } from "./languageAdminClient";
import { loadSavedLanguageDraft } from "./languageSavedDraft";

type Binding = Awaited<ReturnType<typeof createDatabaseTextDraftBinding>>;
type Kind = Parameters<Binding["prepare"]>[0];
function currentSource(client: LanguageAdminClient, binding: Binding, current: () => boolean) {
  if (!current()) throw new Error("Selection changed.");
  if ((["locale", "catalogHash", "mappingHash"] as (keyof LanguageDraftBase)[])
    .some(key => client.config.base[key] !== binding.base[key])) {
    throw new Error("The database text source does not match the registered draft catalog.");
  }
}

// Uses the existing client journal, receipts and revision guards. No client is created or activated here.
export async function saveDatabaseTextDraft(client: LanguageAdminClient, binding: Binding, input: {
  kind: Kind; proposal: unknown; comments: unknown;
  existing?: { draftId: string; expectedRevision: number };
}, current: () => boolean) {
  currentSource(client, binding, current);
  const existing = input.existing ? { draftId: input.existing.draftId, expectedRevision: input.existing.expectedRevision } : null;
  const prepared = await binding.prepare(input.kind, input.proposal, input.comments);
  currentSource(client, binding, current);
  return client.write(existing ? { ...prepared, operation: "edit", ...existing } : { ...prepared, operation: "create" });
}

export async function loadDatabaseTextDraft(client: LanguageAdminClient, binding: Binding, draftId: string, current: () => boolean) {
  currentSource(client, binding, current);
  const saved = await loadSavedLanguageDraft(client, draftId, current);
  currentSource(client, binding, current);
  if (!saved.draft.sourceCurrent) throw new Error("The database text source changed. Review a fresh snapshot.");
  const review = await binding.restore(saved.draft.base, saved.items);
  currentSource(client, binding, current);
  return { saved, review };
}
