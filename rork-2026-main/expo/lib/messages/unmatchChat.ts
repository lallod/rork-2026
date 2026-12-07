import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { fetchChatMatch } from "./chatMatch";
import { withMessageAccount } from "./messageAccount";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function unmatchChat(userId: string, recipientId: string, isCurrent: () => boolean): Promise<void> {
  if (!isSupabaseAuthEnabled() || !UUID.test(userId) || !UUID.test(recipientId) || userId.toLowerCase() === recipientId.toLowerCase()) {
    throw new Error("Invalid chat match");
  }
  await withMessageAccount(userId, isCurrent, async account => {
    if (!account.client) throw new Error("Match service unavailable");
    const matched = await fetchChatMatch(userId, recipientId, isCurrent);
    account.assertCurrent();
    if (!matched) return;
    const { error } = await account.client.rpc("unmatch_dating_pair", {
      target_user_id: recipientId,
      requester_user_id: userId,
    });
    account.assertCurrent();
    if (error) throw error;
    // A void RPC response is not proof that the pair is no longer matched.
    const stillMatched = await fetchChatMatch(userId, recipientId, isCurrent);
    account.assertCurrent();
    if (stillMatched) throw new Error("Match removal was not confirmed");
  });
}
