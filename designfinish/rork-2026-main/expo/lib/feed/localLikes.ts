import AsyncStorage from "@react-native-async-storage/async-storage";

const LOCAL_POST_LIKES_STORAGE_KEY = "kurdlove_local_post_likes";

export interface LocalPostLike {
  userId: string;
  postId: string;
  liked: boolean;
  reactionType: string | null;
  updatedAt: string;
}

function isLocalPostLike(value: unknown): value is LocalPostLike {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<LocalPostLike>;
  return typeof item.userId === "string"
    && typeof item.postId === "string"
    && typeof item.liked === "boolean"
    && (item.reactionType === null || typeof item.reactionType === "string")
    && typeof item.updatedAt === "string";
}

async function readStoredLikes() {
  const rawValue = await AsyncStorage.getItem(LOCAL_POST_LIKES_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isLocalPostLike);
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredLikes(likes: LocalPostLike[]) {
  await AsyncStorage.setItem(LOCAL_POST_LIKES_STORAGE_KEY, JSON.stringify(likes));
}

export async function fetchLocalPostLikes(userId: string): Promise<LocalPostLike[]> {
  const likes = await readStoredLikes();
  return likes.filter((item) => item.userId === userId);
}

export async function fetchLocalPostLike(userId: string, postId: string): Promise<LocalPostLike | null> {
  const likes = await readStoredLikes();
  return likes.find((item) => item.userId === userId && item.postId === postId) ?? null;
}

export async function saveLocalPostLike(userId: string, postId: string, liked: boolean, reactionType: string | null = null) {
  const likes = await readStoredLikes();
  const nextLike: LocalPostLike = {
    userId,
    postId,
    liked,
    reactionType: liked ? reactionType : null,
    updatedAt: new Date().toISOString(),
  };
  const nextLikes = [
    nextLike,
    ...likes.filter((item) => item.userId !== userId || item.postId !== postId),
  ];
  await saveStoredLikes(nextLikes);
  return nextLike;
}
