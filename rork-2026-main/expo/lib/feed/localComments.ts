import AsyncStorage from "@react-native-async-storage/async-storage";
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

function isLocalPostComment(value: unknown): value is LocalPostComment {
  if (!value || typeof value !== "object") {
    return false;
  }

  const comment = value as Partial<LocalPostComment>;
  return typeof comment.id === "string"
    && typeof comment.postId === "string"
    && typeof comment.userId === "string"
    && typeof comment.userName === "string"
    && typeof comment.userAvatar === "string"
    && typeof comment.text === "string"
    && typeof comment.timeAgo === "string"
    && typeof comment.likes === "number"
    && typeof comment.liked === "boolean"
    && Array.isArray(comment.replies)
    && comment.replies.every(isLocalPostComment)
    && typeof comment.createdAt === "string";
}

async function readStoredComments() {
  const rawValue = await AsyncStorage.getItem(LOCAL_POST_COMMENTS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isLocalPostComment).filter((comment) => !isLocalQaArtifactText(comment.id, comment.text));
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredComments(comments: LocalPostComment[]) {
  await AsyncStorage.setItem(LOCAL_POST_COMMENTS_STORAGE_KEY, JSON.stringify(comments));
}

export async function fetchLocalPostComments(postId: string): Promise<LocalPostComment[]> {
  const comments = await readStoredComments();
  return comments.filter((comment) => comment.postId === postId);
}

export async function prependLocalPostComment(comment: LocalPostComment) {
  const comments = await readStoredComments();
  const nextComments = [
    comment,
    ...comments.filter((item) => item.id !== comment.id),
  ];
  await saveStoredComments(nextComments);
  return nextComments.filter((item) => item.postId === comment.postId);
}
