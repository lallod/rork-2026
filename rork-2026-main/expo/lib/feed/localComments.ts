import { createLocalFeedStore } from "@/lib/feed/localFeedStorage";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_POST_COMMENTS_STORAGE_KEY = "kurdlove_local_post_comments";

export interface LocalPostComment {
  id: string;
  postId: string;
  userId: string;
  userName: string;
  userAvatar: string;
  text: string;
  timeAgo: string;
  likes: number;
  liked: boolean;
  replies: LocalPostComment[];
  createdAt: string;
}

function assertId(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    throw new Error("LOCAL_COMMENTS_ID_INVALID");
  }
}

function assertComments(value: unknown): asserts value is LocalPostComment[] {
  if (!Array.isArray(value)) throw new Error("LOCAL_COMMENTS_INVALID");
  const identities = new Set<string>();
  const visit = (items: unknown[], postId?: string, depth = 0) => {
    if (depth > 32) throw new Error("LOCAL_COMMENTS_DEPTH_INVALID");
    for (const value of items) {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("LOCAL_COMMENTS_INVALID");
      const item = value as Partial<LocalPostComment>;
      assertId(item.id);
      assertId(item.postId);
      assertId(item.userId);
      if (identities.has(item.id)) throw new Error("LOCAL_COMMENTS_DUPLICATE");
      identities.add(item.id);
      if ((postId && item.postId !== postId) || typeof item.userName !== "string"
        || typeof item.userAvatar !== "string" || typeof item.text !== "string" || !item.text.trim()
        || typeof item.timeAgo !== "string" || !Number.isSafeInteger(item.likes) || (item.likes as number) < 0
        || typeof item.liked !== "boolean" || !Array.isArray(item.replies)
        || typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt))) {
        throw new Error("LOCAL_COMMENTS_INVALID");
      }
      visit(item.replies, item.postId, depth + 1);
    }
  };
  visit(value);
}

function isVisibleLocalComment(comment: LocalPostComment) {
  return !isLocalQaArtifactText(comment.id, comment.text);
}

const store = createLocalFeedStore(LOCAL_POST_COMMENTS_STORAGE_KEY, assertComments);

function visiblePostComments(comments: LocalPostComment[], postId: string): LocalPostComment[] {
  return comments.filter((item) => item.postId === postId && isVisibleLocalComment(item))
    .map((item) => ({ ...item, replies: visiblePostComments(item.replies, postId) }));
}

export function findLocalPostComment(comments: LocalPostComment[], commentId: string): LocalPostComment | undefined {
  for (const item of comments) {
    if (item.id === commentId) return item;
    const reply = findLocalPostComment(item.replies, commentId);
    if (reply) return reply;
  }
}

export async function fetchLocalPostComments(postId: string, signal?: AbortSignal): Promise<LocalPostComment[]> {
  assertId(postId);
  return store.run(comments => visiblePostComments(comments, postId), signal);
}

export async function prependLocalPostComment(comment: LocalPostComment) {
  assertComments([comment]);
  if (!comment.id.startsWith("local-comment-") || comment.replies.length || !isVisibleLocalComment(comment)
    || Array.from(comment.text).length > 1000) throw new Error("LOCAL_COMMENT_CREATE_INVALID");
  const [snapshot] = store.snapshot([comment]);
  return store.run(async (comments, save) => {
    const existing = findLocalPostComment(comments, snapshot.id);
    if (existing) {
      if (existing.postId !== snapshot.postId || existing.userId !== snapshot.userId || existing.text !== snapshot.text) {
        throw new Error("LOCAL_COMMENT_ID_CONFLICT");
      }
      return visiblePostComments(comments, snapshot.postId);
    }
    const nextComments = [snapshot, ...comments];
    // A rejected write may already be stored. Retry the same ID, never replay or roll back automatically.
    await save(nextComments);
    return visiblePostComments(nextComments, snapshot.postId);
  });
}

function removeCommentRecursive(comments: LocalPostComment[], commentId: string): LocalPostComment[] {
  return comments.flatMap((comment) => comment.id === commentId
    // Keep the replies themselves when their parent is removed, including replies by other owners.
    ? comment.replies
    : [{ ...comment, replies: removeCommentRecursive(comment.replies, commentId) }]);
}

export async function removeLocalPostComment(postId: string, commentId: string, ownerId: string): Promise<LocalPostComment[]> {
  assertId(postId);
  assertId(commentId);
  assertId(ownerId);
  if (!commentId.startsWith("local-comment-")) throw new Error("LOCAL_COMMENT_DELETE_INVALID");
  return store.run(async (comments, save) => {
    const existing = findLocalPostComment(comments, commentId);
    if (!existing) return visiblePostComments(comments, postId);
    if (existing.postId !== postId || !isSameLiveUserId(existing.userId, ownerId)) {
      throw new Error("LOCAL_COMMENT_OWNER_MISMATCH");
    }
    const nextComments = removeCommentRecursive(comments, commentId);
    await save(nextComments);
    return visiblePostComments(nextComments, postId);
  });
}
