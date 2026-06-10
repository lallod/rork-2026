import AsyncStorage from "@react-native-async-storage/async-storage";

const LOCAL_COMMENT_LIKES_STORAGE_KEY = "kurdlove_local_comment_likes";

export interface LocalCommentLike {
  userId: string;
  postId: string;
  commentId: string;
  liked: boolean;
  updatedAt: string;
}

function isLocalCommentLike(value: unknown): value is LocalCommentLike {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<LocalCommentLike>;
  return typeof item.userId === "string"
    && typeof item.postId === "string"
    && typeof item.commentId === "string"
    && typeof item.liked === "boolean"
    && typeof item.updatedAt === "string";
}

async function readStoredCommentLikes() {
  const rawValue = await AsyncStorage.getItem(LOCAL_COMMENT_LIKES_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isLocalCommentLike);
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredCommentLikes(likes: LocalCommentLike[]) {
  await AsyncStorage.setItem(LOCAL_COMMENT_LIKES_STORAGE_KEY, JSON.stringify(likes));
}

export async function fetchLocalCommentLikes(userId: string, postId: string): Promise<LocalCommentLike[]> {
  const likes = await readStoredCommentLikes();
  return likes.filter((item) => item.userId === userId && item.postId === postId);
}

export async function saveLocalCommentLike(userId: string, postId: string, commentId: string, liked: boolean) {
  const likes = await readStoredCommentLikes();
  const nextLike: LocalCommentLike = {
    userId,
    postId,
    commentId,
    liked,
    updatedAt: new Date().toISOString(),
  };
  const nextLikes = [
    nextLike,
    ...likes.filter((item) => item.userId !== userId || item.postId !== postId || item.commentId !== commentId),
  ];
  await saveStoredCommentLikes(nextLikes);
  return nextLike;
}
