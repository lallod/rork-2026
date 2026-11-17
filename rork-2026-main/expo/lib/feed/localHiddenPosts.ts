import { createLocalFeedStore } from "@/lib/feed/localFeedStorage";

const LOCAL_HIDDEN_POSTS_STORAGE_KEY = "kurdlove_local_hidden_posts";

type LocalHiddenPost = {
  userId: string;
  postId: string;
  hiddenAt: string;
};

function assertId(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value || value.trim() !== value) throw new Error("LOCAL_HIDDEN_POST_ID_INVALID");
}

function stablePostId(postId: string) {
  const id = postId.replace(/-page-\d+$/, "");
  assertId(id);
  return id;
}

function assertHiddenPosts(value: unknown): asserts value is LocalHiddenPost[] {
  if (!Array.isArray(value)) throw new Error("LOCAL_HIDDEN_POSTS_INVALID");
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || typeof item.userId !== "string" || item.userId.trim() !== item.userId
      || typeof item.hiddenAt !== "string" || !Number.isFinite(Date.parse(item.hiddenAt))) {
      throw new Error("LOCAL_HIDDEN_POSTS_INVALID");
    }
    assertId(item.postId);
  }
}

const store = createLocalFeedStore(LOCAL_HIDDEN_POSTS_STORAGE_KEY, assertHiddenPosts);
const forUser = (rows: LocalHiddenPost[], userId: string) => rows.filter(item => item.userId === userId).map(item => item.postId);

export async function fetchLocalHiddenPostIds(userId: string): Promise<string[]> {
  if (!userId) return [];
  assertId(userId);
  return store.run(rows => forUser(rows, userId));
}

export async function fetchAllLocalHiddenPostIds(): Promise<string[]> {
  return store.run(rows => rows.map(item => item.postId));
}

export async function hideLocalFeedPost(userId: string, postId: string): Promise<string[]> {
  if (!userId) return [];
  assertId(userId);
  assertId(postId);
  const targetPostId = stablePostId(postId);
  return store.run(async (rows, save) => {
    if (rows.some(item => item.userId === userId && stablePostId(item.postId) === targetPostId)) return forUser(rows, userId);
    const next = [{ userId, postId, hiddenAt: new Date().toISOString() }, ...rows];
    await save(next);
    return forUser(next, userId);
  });
}

export async function unhideLocalFeedPost(userId: string, postId: string): Promise<string[]> {
  if (!userId) return [];
  assertId(userId);
  assertId(postId);
  const targetPostId = stablePostId(postId);
  return store.run(async (rows, save) => {
    const next = rows.filter(item => item.userId !== userId || stablePostId(item.postId) !== targetPostId);
    if (next.length !== rows.length) await save(next);
    return forUser(next, userId);
  });
}

export async function unhideLocalFeedPostEverywhere(postId: string): Promise<string[]> {
  assertId(postId);
  const targetPostId = stablePostId(postId);
  return store.run(async (rows, save) => {
    const next = rows.filter(item => stablePostId(item.postId) !== targetPostId);
    if (next.length !== rows.length) await save(next);
    return next.map(item => item.postId);
  });
}

export async function clearLocalHiddenPostsForUser(userId: string): Promise<string[]> {
  if (!userId) return fetchAllLocalHiddenPostIds();
  assertId(userId);
  return store.run(async (rows, save) => {
    // Legacy ownerless rows remain unclaimed; clearing one account cannot consume them.
    const next = rows.filter(item => item.userId !== userId);
    if (next.length !== rows.length) await save(next);
    return next.map(item => item.postId);
  });
}
