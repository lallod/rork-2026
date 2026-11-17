import { withPublicationAccount, type PublicationAccount } from "./publicationAccount";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REACTIONS = new Set(["like", "love", "fire", "haha", "wow", "sad", "applause", "thoughtful"]);

async function requireVisiblePost(account: PublicationAccount, postId: string) {
  account.assertCurrent();
  const { data, error } = await account.client.from("posts").select("id,status,deleted_at")
    .eq("id", postId).eq("status", "approved").is("deleted_at", null).maybeSingle();
  account.assertCurrent();
  if (error) throw error;
  if (!data || data.id !== postId || data.status !== "approved" || data.deleted_at !== null) {
    throw new Error("Post is not available");
  }
}

export async function setSupabasePostReaction(postId: string, expectedUserId: string, liked: boolean, reaction: string): Promise<boolean> {
  if (!UUID.test(postId) || typeof liked !== "boolean" || !REACTIONS.has(reaction)) {
    throw new Error("Invalid post reaction");
  }
  return withPublicationAccount(expectedUserId, async (account) => {
    await requireVisiblePost(account, postId);
    let writeError: unknown;
    try {
      const result = liked
        ? await account.client.from("post_reactions").upsert({ post_id: postId, user_id: account.userId, reaction }, { onConflict: "post_id,user_id" })
        : await account.client.from("post_reactions").delete().eq("post_id", postId).eq("user_id", account.userId);
      writeError = result.error;
    } catch (error) {
      writeError = error;
    }
    account.assertCurrent();
    // Confirm the owner's exact state after a lost acknowledgement, without replaying the write.
    const own = await account.client.from("post_reactions").select("post_id,user_id,reaction")
      .eq("post_id", postId).eq("user_id", account.userId).maybeSingle();
    account.assertCurrent();
    if (own.error) throw own.error;
    const confirmed = liked
      ? own.data?.post_id === postId && own.data.user_id === account.userId && own.data.reaction === reaction
      : own.data === null;
    if (!confirmed) throw writeError ?? new Error("Invalid post reaction confirmation");
    // An absent reaction is not success if the post disappeared during the request.
    await requireVisiblePost(account, postId);
    return liked;
  });
}
