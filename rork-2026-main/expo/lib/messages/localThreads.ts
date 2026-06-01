import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ChatMessage } from "@/mocks/chatMessages";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_CHAT_THREADS_STORAGE_KEY = "kurdlove_local_chat_threads";

type StoredChatThread = {
  userId: string;
  recipientId: string;
  messages: ChatMessage[];
  updatedAt: string;
};

function threadKey(userId: string, recipientId: string) {
  return `${userId}::${recipientId}`;
}

function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") {
    return false;
  }

  const message = value as Partial<ChatMessage>;
  return typeof message.id === "string"
    && typeof message.senderId === "string"
    && typeof message.text === "string"
    && typeof message.timestamp === "string"
    && typeof message.read === "boolean"
    && (message.type === "text" || message.type === "voice" || message.type === "image" || message.type === "gif")
    && (typeof message.mediaUri === "undefined" || typeof message.mediaUri === "string")
    && (typeof message.replyTo === "undefined" || typeof message.replyTo === "string")
    && (typeof message.sharedServiceId === "undefined" || typeof message.sharedServiceId === "string")
    && (typeof message.sharedServiceName === "undefined" || typeof message.sharedServiceName === "string")
    && (typeof message.sharedServiceImage === "undefined" || typeof message.sharedServiceImage === "string")
    && (typeof message.sharedEventId === "undefined" || typeof message.sharedEventId === "string")
    && (typeof message.sharedEventName === "undefined" || typeof message.sharedEventName === "string")
    && (typeof message.sharedEventImage === "undefined" || typeof message.sharedEventImage === "string")
    && (typeof message.sharedProfileId === "undefined" || typeof message.sharedProfileId === "string")
    && (typeof message.sharedProfileName === "undefined" || typeof message.sharedProfileName === "string")
    && (typeof message.sharedProfileImage === "undefined" || typeof message.sharedProfileImage === "string")
    && (typeof message.sharedPostId === "undefined" || typeof message.sharedPostId === "string")
    && (typeof message.sharedPostName === "undefined" || typeof message.sharedPostName === "string")
    && (typeof message.sharedPostImage === "undefined" || typeof message.sharedPostImage === "string");
}

function isStoredChatThread(value: unknown): value is StoredChatThread {
  if (!value || typeof value !== "object") {
    return false;
  }

  const thread = value as Partial<StoredChatThread>;
  return typeof thread.userId === "string"
    && typeof thread.recipientId === "string"
    && Array.isArray(thread.messages)
    && thread.messages.every(isChatMessage)
    && typeof thread.updatedAt === "string";
}

async function readStoredThreads() {
  const rawValue = await AsyncStorage.getItem(LOCAL_CHAT_THREADS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isStoredChatThread);
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredThreads(threads: StoredChatThread[]) {
  await AsyncStorage.setItem(LOCAL_CHAT_THREADS_STORAGE_KEY, JSON.stringify(threads));
}

function withoutQaMessages(messages: ChatMessage[]) {
  const seenIds = new Set<string>();
  return messages.filter((message) => {
    if (isLocalQaArtifactText(message.id, message.text, message.mediaUri) || seenIds.has(message.id)) {
      return false;
    }
    seenIds.add(message.id);
    return true;
  });
}

export async function fetchLocalChatMessages(userId: string, recipientId: string, fallbackMessages: ChatMessage[] = []): Promise<ChatMessage[]> {
  const threads = await readStoredThreads();
  const storedThread = threads.find((thread) => threadKey(thread.userId, thread.recipientId) === threadKey(userId, recipientId));
  return withoutQaMessages(storedThread?.messages ?? fallbackMessages);
}

export async function appendLocalChatMessage(userId: string, recipientId: string, message: ChatMessage, fallbackMessages: ChatMessage[] = []) {
  const threads = await readStoredThreads();
  const key = threadKey(userId, recipientId);
  const currentThread = threads.find((thread) => threadKey(thread.userId, thread.recipientId) === key);
  const currentMessages = withoutQaMessages(currentThread?.messages ?? fallbackMessages);
  const nextMessages = isLocalQaArtifactText(message.id, message.text, message.mediaUri)
    ? currentMessages
    : [...currentMessages.filter((item) => item.id !== message.id), message];
  const nextThread: StoredChatThread = {
    userId,
    recipientId,
    messages: nextMessages,
    updatedAt: new Date().toISOString(),
  };
  const nextThreads = [
    nextThread,
    ...threads.filter((thread) => threadKey(thread.userId, thread.recipientId) !== key),
  ];
  await saveStoredThreads(nextThreads);
  return nextThread.messages;
}
