import AsyncStorage from "@react-native-async-storage/async-storage";

const LOCAL_STORY_LIKES_STORAGE_KEY = "kurdlove_local_story_likes";

export interface LocalStoryLike {
  userId: string;
  storyId: string;
  liked: boolean;
  updatedAt: string;
}

function isLocalStoryLike(value: unknown): value is LocalStoryLike {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<LocalStoryLike>;
  return typeof item.userId === "string"
    && typeof item.storyId === "string"
    && typeof item.liked === "boolean"
    && typeof item.updatedAt === "string";
}

async function readStoredStoryLikes() {
  const rawValue = await AsyncStorage.getItem(LOCAL_STORY_LIKES_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isLocalStoryLike);
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredStoryLikes(likes: LocalStoryLike[]) {
  await AsyncStorage.setItem(LOCAL_STORY_LIKES_STORAGE_KEY, JSON.stringify(likes));
}

export async function fetchLocalStoryLike(userId: string, storyId: string): Promise<boolean> {
  const likes = await readStoredStoryLikes();
  return likes.find((item) => item.userId === userId && item.storyId === storyId)?.liked ?? false;
}

export async function saveLocalStoryLike(userId: string, storyId: string, liked: boolean) {
  const likes = await readStoredStoryLikes();
  const nextLike: LocalStoryLike = {
    userId,
    storyId,
    liked,
    updatedAt: new Date().toISOString(),
  };
  const nextLikes = [
    nextLike,
    ...likes.filter((item) => item.userId !== userId || item.storyId !== storyId),
  ];
  await saveStoredStoryLikes(nextLikes);
  return nextLike;
}
