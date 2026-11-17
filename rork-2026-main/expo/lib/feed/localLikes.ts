import { createLocalFeedStore } from "@/lib/feed/localFeedStorage";

const LOCAL_POST_LIKES_STORAGE_KEY = "kurdlove_local_post_likes";

export interface LocalPostLike {
  userId: string;
  postId: string;
  liked: boolean;
  reactionType: string | null;
  updatedAt: string;
}

function assertId(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    throw new Error("LOCAL_POST_LIKES_ID_INVALID");
  }
}

function assertLocalPostLike(value: unknown): asserts value is LocalPostLike {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("LOCAL_POST_LIKES_INVALID");
  }
  const item = value as Partial<LocalPostLike>;
  assertId(item.userId);
  assertId(item.postId);
  if (typeof item.liked !== "boolean"
    || !(item.reactionType === null || (typeof item.reactionType === "string" && item.reactionType.trim()))
    || (!item.liked && item.reactionType !== null)
    || typeof item.updatedAt !== "string" || !Number.isFinite(Date.parse(item.updatedAt))) {
    throw new Error("LOCAL_POST_LIKES_INVALID");
  }
}

function assertLikes(parsed: unknown): asserts parsed is LocalPostLike[] {
  if (!Array.isArray(parsed)) throw new Error("LOCAL_POST_LIKES_INVALID");
  const pairs = new Set<string>();
  for (const item of parsed) {
    assertLocalPostLike(item);
    const pair = JSON.stringify([item.userId, item.postId]);
    if (pairs.has(pair)) throw new Error("LOCAL_POST_LIKES_DUPLICATE");
    pairs.add(pair);
  }
}

const store = createLocalFeedStore(LOCAL_POST_LIKES_STORAGE_KEY, assertLikes);

export async function fetchLocalPostLikes(userId: string): Promise<LocalPostLike[]> {
  assertId(userId);
  return store.run(likes => likes.filter((item) => item.userId === userId));
}

export async function fetchLocalPostLike(userId: string, postId: string): Promise<LocalPostLike | null> {
  assertId(userId);
  assertId(postId);
  return store.run(likes => likes.find((item) => item.userId === userId && item.postId === postId) ?? null);
}

export async function saveLocalPostLike(userId: string, postId: string, liked: boolean, reactionType: string | null = null) {
  assertId(userId);
  assertId(postId);
  if (typeof liked !== "boolean" || !(reactionType === null
    || ["like", "love", "fire", "haha", "wow", "sad", "applause", "thoughtful"].includes(reactionType))) {
    throw new Error("LOCAL_POST_LIKES_REACTION_INVALID");
  }
  return store.run(async (likes, save) => {
    const index = likes.findIndex((item) => item.userId === userId && item.postId === postId);
    if (index >= 0 && likes[index].liked === liked && likes[index].reactionType === (liked ? reactionType : null)) return likes[index];
    const nextLike: LocalPostLike = {
      ...(index < 0 ? {} : likes[index]),
      userId, postId, liked, reactionType: liked ? reactionType : null,
      updatedAt: new Date().toISOString(),
    };
    if (index < 0) likes.unshift(nextLike);
    else likes[index] = nextLike;
    // A rejected write is not rolled back or replayed, even if its acknowledgement was lost.
    await save(likes);
    return nextLike;
  });
}
