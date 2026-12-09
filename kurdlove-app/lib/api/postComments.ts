import { withPublicationAccount, type PublicationAccount } from "./publicationAccount";
import { fetchCommentAuthors } from "./commentAuthors";
import type { LivePostComment } from "./social";

const COMMENT_LIMIT = 100;
const REACTION_PAGE_SIZE = 500;
const REACTION_LIMIT = 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const invalid = () => new Error("Could not load comments");
const uuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

function rows(value: unknown, limit: number): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length > limit) throw invalid();
  return value.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw invalid();
    return row as Record<string, unknown>;
  });
}

async function commentReactions(commentIds: string[], account: PublicationAccount) {
  const likes = new Map<string, number>();
  const liked = new Set<string>();
  const pairs = new Set<string>();
  let expectedTotal: number | undefined;
  for (let offset = 0; commentIds.length && offset < REACTION_LIMIT; offset += REACTION_PAGE_SIZE) {
    account.assertCurrent();
    const result = await account.client.from("post_comment_reactions")
      .select("comment_id,user_id", { count: "exact" }).in("comment_id", commentIds)
      .order("comment_id", { ascending: true }).order("user_id", { ascending: true })
      .range(offset, offset + REACTION_PAGE_SIZE - 1);
    account.assertCurrent();
    if (result.error) throw result.error;
    const total = result.count;
    if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0 || total > REACTION_LIMIT
      || (expectedTotal !== undefined && total !== expectedTotal)) throw invalid();
    expectedTotal = total;
    const page = rows(result.data, REACTION_PAGE_SIZE);
    // Never display a truncated or changing response as a complete reaction count.
    if (page.length !== Math.min(REACTION_PAGE_SIZE, total - offset)) throw invalid();
    for (const row of page) {
      if (!uuid(row.comment_id) || !commentIds.includes(row.comment_id) || !uuid(row.user_id)) throw invalid();
      const key = `${row.comment_id}:${row.user_id}`;
      if (pairs.has(key)) throw invalid();
      pairs.add(key);
      likes.set(row.comment_id, (likes.get(row.comment_id) ?? 0) + 1);
      if (row.user_id === account.userId) liked.add(row.comment_id);
    }
    if (offset + page.length === total) break;
  }
  return { likes, liked };
}

export async function fetchSupabasePostComments(postId: string, expectedUserId: string, signal?: AbortSignal): Promise<LivePostComment[]> {
  if (!uuid(postId)) throw invalid();
  return withPublicationAccount(expectedUserId, async (scope) => {
    const account: PublicationAccount = { ...scope, assertCurrent: () => {
      scope.assertCurrent();
      if (signal?.aborted) throw invalid();
    } };
    account.assertCurrent();
    const result = await account.client.from("post_comments")
      .select("id,post_id,author_id,body,created_at,status,deleted_at")
      .eq("post_id", postId).eq("status", "approved").is("deleted_at", null)
      .order("created_at", { ascending: true }).order("id", { ascending: true }).limit(COMMENT_LIMIT);
    account.assertCurrent();
    if (result.error) throw result.error;
    const seen = new Set<string>();
    const comments: LivePostComment[] = rows(result.data, COMMENT_LIMIT).map((row) => {
      if (!uuid(row.id) || seen.has(row.id) || row.post_id !== postId || !uuid(row.author_id)
        || typeof row.body !== "string" || !row.body.trim() || Array.from(row.body.trim()).length > 1000
        || typeof row.created_at !== "string" || !Number.isFinite(Date.parse(row.created_at))
        || row.status !== "approved" || row.deleted_at !== null) throw invalid();
      seen.add(row.id);
      return { id: row.id, postId, authorId: row.author_id, body: row.body, createdAt: row.created_at, likes: 0, liked: false };
    });
    const authors = await fetchCommentAuthors([...new Set(comments.map((comment) => comment.authorId))], account);
    account.assertCurrent();
    const visible = comments.filter((comment) => authors.has(comment.authorId));
    const reactions = await commentReactions(visible.map((comment) => comment.id), account);
    account.assertCurrent();
    return visible.map((comment) => ({
      ...comment, author: authors.get(comment.authorId)!,
      likes: reactions.likes.get(comment.id) ?? 0, liked: reactions.liked.has(comment.id),
    })).sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id));
  });
}
