import { createLocalFeedStore } from "@/lib/feed/localFeedStorage";

const LOCAL_COMMENT_LIKES_STORAGE_KEY = "kurdlove_local_comment_likes";

export interface LocalCommentLike {
  userId: string;
  postId: string;
  commentId: string;
  liked: boolean;
  updatedAt: string;
}

function assertId(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    throw new Error("LOCAL_COMMENT_LIKES_ID_INVALID");
  }
}

function assertLike(value: unknown): asserts value is LocalCommentLike {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("LOCAL_COMMENT_LIKES_INVALID");
  }
  const item = value as Partial<LocalCommentLike>;
  assertId(item.userId);
  assertId(item.postId);
  assertId(item.commentId);
  if (typeof item.liked !== "boolean" || typeof item.updatedAt !== "string"
    || !Number.isFinite(Date.parse(item.updatedAt))) {
    throw new Error("LOCAL_COMMENT_LIKES_INVALID");
  }
}

function assertLikes(parsed: unknown): asserts parsed is LocalCommentLike[] {
  if (!Array.isArray(parsed)) throw new Error("LOCAL_COMMENT_LIKES_INVALID");
  const identities = new Set<string>();
  for (const item of parsed) {
    assertLike(item);
    const identity = JSON.stringify([item.userId, item.postId, item.commentId]);
    if (identities.has(identity)) throw new Error("LOCAL_COMMENT_LIKES_DUPLICATE");
    identities.add(identity);
  }
}

const store = createLocalFeedStore(LOCAL_COMMENT_LIKES_STORAGE_KEY, assertLikes);

export async function fetchLocalCommentLikes(userId: string, postId: string): Promise<LocalCommentLike[]> {
  assertId(userId);
  assertId(postId);
  return store.run(likes => likes.filter((item) => item.userId === userId && item.postId === postId));
}

export async function saveLocalCommentLike(userId: string, postId: string, commentId: string, liked: boolean) {
  assertId(userId);
  assertId(postId);
  assertId(commentId);
  if (typeof liked !== "boolean") throw new Error("LOCAL_COMMENT_LIKES_INVALID");
  return store.run(async (likes, save) => {
    const index = likes.findIndex((item) => item.userId === userId && item.postId === postId && item.commentId === commentId);
    if (index >= 0 && likes[index].liked === liked) return likes[index];
    const nextLike: LocalCommentLike = {
      ...(index < 0 ? {} : likes[index]),
      userId, postId, commentId, liked, updatedAt: new Date().toISOString(),
    };
    if (index < 0) likes.unshift(nextLike);
    else likes[index] = nextLike;
    // Do not roll back or replay a rejected write: its acknowledgement may have been lost.
    await save(likes);
    return nextLike;
  });
}
