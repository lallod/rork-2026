import { withPublicationAccount, type PublicationAccount } from "./publicationAccount";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const columns = "id,organizer_id,deleted_at";
const invalid = () => new Error("Could not confirm event removal");

function ownedRow(value: unknown, id: string, owner: string): { deleted_at: string | null } {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const row = value as Record<string, unknown>;
  if (row.id !== id || row.organizer_id !== owner || (row.deleted_at !== null
    && (typeof row.deleted_at !== "string" || !TIMESTAMP.test(row.deleted_at) || !Number.isFinite(Date.parse(row.deleted_at))))) throw invalid();
  return { deleted_at: row.deleted_at as string | null };
}

async function readOwned(account: PublicationAccount, id: string) {
  account.assertCurrent();
  const { data, error } = await account.client.from("events").select(columns)
    .eq("id", id).eq("organizer_id", account.userId).maybeSingle();
  account.assertCurrent();
  if (error) throw error;
  // Absence may mean denied visibility, not a successful deletion.
  return ownedRow(data, id, account.userId);
}

export async function removeSupabaseEvent(id: string, expectedUserId: string): Promise<void> {
  if (typeof id !== "string" || !UUID.test(id)) throw invalid();
  return withPublicationAccount(expectedUserId, async (account) => {
    const existing = await readOwned(account, id);
    if (existing.deleted_at !== null) return;
    let writeError: unknown;
    try {
      account.assertCurrent();
      const { data, error } = await account.client.from("events")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id).eq("organizer_id", account.userId).is("deleted_at", null)
        .select(columns).maybeSingle();
      account.assertCurrent();
      if (error) throw error;
      if (ownedRow(data, id, account.userId).deleted_at === null) throw invalid();
      return;
    } catch (error) { writeError = error; }
    account.assertCurrent();
    // One owner-bound reconciliation read after an uncertain write; never replay here.
    try {
      if ((await readOwned(account, id)).deleted_at !== null) return;
    } catch { account.assertCurrent(); }
    throw writeError ?? invalid();
  });
}
