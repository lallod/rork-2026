import { withPublicationAccount, type PublicationAccount } from "./publicationAccount";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const columns = "id,owner_id,deleted_at";
const invalid = () => new Error("Could not confirm service removal");

function ownedRow(value: unknown, id: string, owner: string): { deleted_at: string | null } {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const row = value as Record<string, unknown>;
  if (row.id !== id || row.owner_id !== owner || (row.deleted_at !== null
    && (typeof row.deleted_at !== "string" || !TIMESTAMP.test(row.deleted_at) || !Number.isFinite(Date.parse(row.deleted_at))))) throw invalid();
  return { deleted_at: row.deleted_at as string | null };
}

async function readOwned(account: PublicationAccount, id: string) {
  account.assertCurrent();
  const { data, error } = await account.client.from("service_providers").select(columns)
    .eq("id", id).eq("owner_id", account.userId).maybeSingle();
  account.assertCurrent();
  if (error) throw error;
  // An absent row can mean denied visibility, not a successful removal.
  return ownedRow(data, id, account.userId);
}

export async function removeSupabaseService(id: string, expectedUserId: string): Promise<void> {
  if (typeof id !== "string" || !UUID.test(id)) throw invalid();
  return withPublicationAccount(expectedUserId, async (account) => {
    if ((await readOwned(account, id)).deleted_at !== null) return;
    let writeError: unknown;
    try {
      account.assertCurrent();
      const { data, error } = await account.client.from("service_providers")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id).eq("owner_id", account.userId).is("deleted_at", null)
        .select(columns).maybeSingle();
      account.assertCurrent();
      if (error) throw error;
      if (ownedRow(data, id, account.userId).deleted_at === null) throw invalid();
      return;
    } catch (error) { writeError = error; }
    account.assertCurrent();
    // Reconcile one uncertain response without replaying the write.
    try {
      if ((await readOwned(account, id)).deleted_at !== null) return;
    } catch { account.assertCurrent(); }
    throw writeError ?? invalid();
  });
}
