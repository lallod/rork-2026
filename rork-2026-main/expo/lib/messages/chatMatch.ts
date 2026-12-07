import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { withMessageAccount } from "./messageAccount";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchChatMatch(userId: string, recipientId: string, isCurrent: () => boolean): Promise<boolean> {
  // Other transports do not yet expose a confirmed-match contract.
  if (!isSupabaseAuthEnabled()) return false;
  if (!UUID.test(userId) || !UUID.test(recipientId) || userId === recipientId) return false;
  return withMessageAccount(userId, isCurrent, async account => {
    if (!account.client) return false;
    const { data, error } = await account.client.from("matches")
      .select("id, user_a_id, user_b_id, unmatched_at")
      .or(`and(user_a_id.eq.${userId},user_b_id.eq.${recipientId}),and(user_a_id.eq.${recipientId},user_b_id.eq.${userId})`)
      .is("unmatched_at", null)
      .limit(1);
    account.assertCurrent();
    if (error) throw error;
    if (!Array.isArray(data) || data.length > 1) throw new Error("Invalid chat match response");
    if (!data.length) return false;
    const row = data[0];
    if (!row || typeof row.id !== "string" || !UUID.test(row.id) || row.unmatched_at !== null
      || !((row.user_a_id === userId && row.user_b_id === recipientId)
        || (row.user_b_id === userId && row.user_a_id === recipientId))) {
      throw new Error("Invalid chat match response");
    }
    return true;
  });
}

export async function fetchEndedChatMatch(userId: string, recipientId: string, isCurrent: () => boolean): Promise<boolean> {
  if (!isSupabaseAuthEnabled()) return false;
  if (!UUID.test(userId) || !UUID.test(recipientId) || userId === recipientId) return false;
  return withMessageAccount(userId, isCurrent, async account => {
    if (!account.client) return false;
    const { data, error } = await account.client.from("matches")
      .select("id, user_a_id, user_b_id, unmatched_at")
      .or(`and(user_a_id.eq.${userId},user_b_id.eq.${recipientId}),and(user_a_id.eq.${recipientId},user_b_id.eq.${userId})`)
      .not("unmatched_at", "is", null)
      .limit(1);
    account.assertCurrent();
    if (error) throw error;
    if (!Array.isArray(data) || data.length > 1) throw new Error("Invalid chat match response");
    if (!data.length) return false;
    const row = data[0];
    if (!row || typeof row.id !== "string" || !UUID.test(row.id)
      || typeof row.unmatched_at !== "string" || !Number.isFinite(Date.parse(row.unmatched_at))
      || !((row.user_a_id === userId && row.user_b_id === recipientId)
        || (row.user_b_id === userId && row.user_a_id === recipientId))) {
      throw new Error("Invalid chat match response");
    }
    return true;
  });
}
