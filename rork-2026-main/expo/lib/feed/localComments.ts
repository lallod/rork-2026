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

function isMentionOnlyComment(text: string) {
  const wordsAfterAt = text.trim().match(/^@([\p{L}\p{M}'-]+(?:\s+[\p{L}\p{M}'-]+){0,2})$/u)?.[1];
  return Boolean(wordsAfterAt);
}

function isVisibleLocalComment(comment: LocalPostComment) {
  return !isLocalQaArtifactText(comment.id, comment.text) && !isMentionOnlyComment(comment.text);
}

function normalizeDedupeText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function getLocalCommentDedupeKey(comment: LocalPostComment) {
  return [
    comment.postId,
    comment.userId,
    normalizeDedupeText(comment.text),
  ].join("|");
}

function dedupeLocalComments(comments: LocalPostComment[]) {
  const seenIds = new Set<string>();
  const seenContentKeys = new Set<string>();
  return comments.filter((comment) => {
    const contentKey = getLocalCommentDedupeKey(comment);
    if (seenIds.has(comment.id) || seenContentKeys.has(contentKey)) {
      return false;
    }
    seenIds.add(comment.id);
    seenContentKeys.add(contentKey);
    return true;
  });
}

async function readStoredCommentsRaw() {
  const rawValue = await AsyncStorage.getItem(LOCAL_POST_COMMENTS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return dedupeLocalComments(parsed.filter(isLocalPostComment));
    }
  } catch {
    return [];
  }

  return [];
}

async function readVisibleStoredComments() {
  const comments = await readStoredCommentsRaw();
  return comments.filter(isVisibleLocalComment);
}

async function saveStoredComments(comments: LocalPostComment[]) {
  await AsyncStorage.setItem(LOCAL_POST_COMMENTS_STORAGE_KEY, JSON.stringify(dedupeLocalComments(comments)));
}

export async function fetchLocalPostComments(postId: string): Promise<LocalPostComment[]> {
  const comments = await readVisibleStoredComments();
  return comments.filter((comment) => comment.postId === postId);
}

export async function prependLocalPostComment(comment: LocalPostComment) {
  const comments = (await readStoredCommentsRaw()).filter(isVisibleLocalComment);
  const commentDedupeKey = getLocalCommentDedupeKey(comment);
  const nextComments = !isVisibleLocalComment(comment)
    ? comments
    : [
      comment,
      ...comments.filter((item) => item.id !== comment.id && getLocalCommentDedupeKey(item) !== commentDedupeKey),
    ];
  await saveStoredComments(nextComments);
  return nextComments.filter((item) => item.postId === comment.postId && isVisibleLocalComment(item));
}
