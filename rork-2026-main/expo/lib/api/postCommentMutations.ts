import { confirmPublication, withPublicationAccount, type PublicationAccount } from "./publicationAccount";
import type { LivePostComment } from "./social";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const date = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));

async function confirmedRow<T extends { id: string }>(
  account: PublicationAccount,
  query: PromiseLike<{ data: unknown; error: unknown }>,
  validate: (value: unknown) => T,
) {
  account.assertCurrent();
  const { data, error } = await query;
  account.assertCurrent();
  return { data: error ? null : validate(data), error };
}

export async function createSupabasePostComment(postId: string, body: string, expectedUserId: string, clientActionId: string): Promise<LivePostComment> {
  if (!UUID.test(postId) || !UUID.test(clientActionId)) throw new Error("Comment is not available");
  const cleanBody = body.trim();
  if (!cleanBody || Array.from(cleanBody).length > 1000) throw new Error("Comment must contain between 1 and 1000 characters.");
  return withPublicationAccount(expectedUserId, async (account) => {
    const columns = "id,post_id,author_id,body,created_at,status,deleted_at";
    const validate = (value: unknown): LivePostComment => {
      const row = record(value);
      if (!row || row.id !== clientActionId || row.post_id !== postId || row.author_id !== account.userId
        || row.body !== cleanBody || row.status !== "approved" || row.deleted_at !== null || !date(row.created_at)) {
        throw new Error("Invalid create post comment payload");
      }
      return { id: clientActionId, postId, authorId: account.userId, body: cleanBody, createdAt: row.created_at, liked: false, likes: 0 };
    };
    // Recover a lost acknowledgement by reading this exact action, never by replaying it.
    return confirmPublication({
      id: clientActionId, account,
      insert: () => confirmedRow(account, account.client.from("post_comments").insert({
        id: clientActionId, post_id: postId, author_id: account.userId, body: cleanBody, status: "approved",
      }).select(columns).single(), validate),
      findExisting: () => confirmedRow(account, account.client.from("post_comments").select(columns)
        .eq("id", clientActionId).eq("post_id", postId).eq("author_id", account.userId)
        .eq("status", "approved").is("deleted_at", null).maybeSingle(), validate),
    });
  });
}

export async function deleteSupabasePostComment(postId: string, commentId: string, expectedUserId: string): Promise<void> {
  if (!UUID.test(postId) || !UUID.test(commentId)) throw new Error("Comment is not available");
  return withPublicationAccount(expectedUserId, async (account) => {
    const columns = "id,post_id,author_id,deleted_at";
    const validate = (value: unknown) => {
      const row = record(value);
      if (!row || row.id !== commentId || row.post_id !== postId || row.author_id !== account.userId || !date(row.deleted_at)) {
        throw new Error("Comment was not found or cannot be deleted.");
      }
      return { id: commentId };
    };
    await confirmPublication({
      id: commentId, account,
      insert: () => confirmedRow(account, account.client.from("post_comments").update({ deleted_at: new Date().toISOString() })
        .eq("id", commentId).eq("post_id", postId).eq("author_id", account.userId)
        .is("deleted_at", null).select(columns).maybeSingle(), validate),
      // Absence is not proof of deletion: the owner's soft-deleted row must be visible.
      findExisting: () => confirmedRow(account, account.client.from("post_comments").select(columns)
        .eq("id", commentId).eq("post_id", postId).eq("author_id", account.userId).maybeSingle(), validate),
    });
  });
}

export async function likeSupabasePostComment(postId: string, commentId: string, expectedUserId: string, liked: boolean): Promise<{ liked: boolean; likes: number }> {
  if (!UUID.test(postId) || !UUID.test(commentId) || typeof liked !== "boolean") throw new Error("Comment is not available");
  return withPublicationAccount(expectedUserId, async (account) => {
    const target = await account.client.from("post_comments").select("id,post_id,status,deleted_at")
      .eq("id", commentId).eq("post_id", postId).eq("status", "approved").is("deleted_at", null).maybeSingle();
    account.assertCurrent();
    if (target.error) throw target.error;
    const comment = record(target.data);
    if (!comment || comment.id !== commentId || comment.post_id !== postId || comment.status !== "approved" || comment.deleted_at !== null) {
      throw new Error("Comment is not available");
    }
    let writeError: unknown;
    try {
      const result = liked
        ? await account.client.from("post_comment_reactions").upsert({ comment_id: commentId, user_id: account.userId, reaction: "like" }, { onConflict: "comment_id,user_id" })
        : await account.client.from("post_comment_reactions").delete().eq("comment_id", commentId).eq("user_id", account.userId);
      writeError = result.error;
    } catch (error) {
      writeError = error;
    }
    account.assertCurrent();
    // A transport response alone cannot confirm the requested reaction state.
    const own = await account.client.from("post_comment_reactions").select("comment_id,user_id,reaction")
      .eq("comment_id", commentId).eq("user_id", account.userId).maybeSingle();
    account.assertCurrent();
    if (own.error) throw own.error;
    const row = record(own.data);
    const confirmed = liked
      ? row?.comment_id === commentId && row.user_id === account.userId && row.reaction === "like"
      : own.data === null;
    if (!confirmed) throw writeError ?? new Error("Invalid post comment reaction payload");
    const { count, error } = await account.client.from("post_comment_reactions")
      .select("comment_id", { count: "exact", head: true }).eq("comment_id", commentId);
    account.assertCurrent();
    if (error) throw error;
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < (liked ? 1 : 0)) {
      throw new Error("Invalid post comment reaction payload");
    }
    // This is the count visible under RLS, not a server-provided global aggregate.
    return { liked, likes: count };
  });
}
