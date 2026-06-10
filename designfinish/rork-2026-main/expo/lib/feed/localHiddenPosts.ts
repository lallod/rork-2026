import AsyncStorage from "@react-native-async-storage/async-storage";

const LOCAL_HIDDEN_POSTS_STORAGE_KEY = "kurdlove_local_hidden_posts";

type LocalHiddenPost = {
  userId: string;
  postId: string;
  hiddenAt: string;
};

function stablePostId(postId: string) {
  return postId.replace(/-page-\d+$/, "");
}

function belongsToUser(itemUserId: string, currentUserId: string) {
  return itemUserId === currentUserId || (Boolean(currentUserId) && itemUserId === "");
}

function isLocalHiddenPost(value: unknown): value is LocalHiddenPost {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<LocalHiddenPost>;
  return typeof item.userId === "string"
    && typeof item.postId === "string"
    && typeof item.hiddenAt === "string";
}

async function readStoredHiddenPosts(): Promise<LocalHiddenPost[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_HIDDEN_POSTS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isLocalHiddenPost);
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredHiddenPosts(items: LocalHiddenPost[]) {
  await AsyncStorage.setItem(LOCAL_HIDDEN_POSTS_STORAGE_KEY, JSON.stringify(items));
}

export async function fetchLocalHiddenPostIds(userId: string): Promise<string[]> {
  const hiddenPosts = await readStoredHiddenPosts();
  return hiddenPosts.filter((item) => belongsToUser(item.userId, userId)).map((item) => item.postId);
}

export async function fetchAllLocalHiddenPostIds(): Promise<string[]> {
  const hiddenPosts = await readStoredHiddenPosts();
  return hiddenPosts.map((item) => item.postId);
}

export async function hideLocalFeedPost(userId: string, postId: string): Promise<string[]> {
  if (!userId) {
    return [];
  }

  const hiddenPosts = await readStoredHiddenPosts();
  const targetPostId = stablePostId(postId);
  const alreadyHidden = hiddenPosts.some((item) => belongsToUser(item.userId, userId) && stablePostId(item.postId) === targetPostId);
  const nextHiddenPosts = alreadyHidden
    ? hiddenPosts
    : [
      { userId, postId, hiddenAt: new Date().toISOString() },
      ...hiddenPosts,
    ];

  await saveStoredHiddenPosts(nextHiddenPosts);
  return nextHiddenPosts.filter((item) => belongsToUser(item.userId, userId)).map((item) => item.postId);
}

export async function unhideLocalFeedPost(userId: string, postId: string): Promise<string[]> {
  if (!userId) {
    return [];
  }

  const targetPostId = stablePostId(postId);
  const hiddenPosts = await readStoredHiddenPosts();
  const nextHiddenPosts = hiddenPosts.filter((item) => (
    !belongsToUser(item.userId, userId) || stablePostId(item.postId) !== targetPostId
  ));

  await saveStoredHiddenPosts(nextHiddenPosts);
  return nextHiddenPosts.filter((item) => belongsToUser(item.userId, userId)).map((item) => item.postId);
}

export async function unhideLocalFeedPostEverywhere(postId: string): Promise<string[]> {
  const targetPostId = stablePostId(postId);
  const hiddenPosts = await readStoredHiddenPosts();
  const nextHiddenPosts = hiddenPosts.filter((item) => stablePostId(item.postId) !== targetPostId);

  await saveStoredHiddenPosts(nextHiddenPosts);
  return nextHiddenPosts.map((item) => item.postId);
}

export async function clearLocalHiddenPostsForUser(userId: string): Promise<string[]> {
  if (!userId) {
    return fetchAllLocalHiddenPostIds();
  }

  const hiddenPosts = await readStoredHiddenPosts();
  const nextHiddenPosts = hiddenPosts.filter((item) => !belongsToUser(item.userId, userId));

  await saveStoredHiddenPosts(nextHiddenPosts);
  return nextHiddenPosts.map((item) => item.postId);
}
