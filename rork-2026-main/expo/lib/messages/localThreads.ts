import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ChatMessage } from "@/mocks/chatMessages";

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
    && (typeof message.sharedEventId === "undefined" || typeof message.sharedEventId === "string");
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

export async function fetchLocalChatMessages(userId: string, recipientId: string, fallbackMessages: ChatMessage[] = []): Promise<ChatMessage[]> {
  const threads = await readStoredThreads();
  const storedThread = threads.find((thread) => threadKey(thread.userId, thread.recipientId) === threadKey(userId, recipientId));
  return storedThread?.messages ?? fallbackMessages;
}

export async function appendLocalChatMessage(userId: string, recipientId: string, message: ChatMessage, fallbackMessages: ChatMessage[] = []) {
  const threads = await readStoredThreads();
  const key = threadKey(userId, recipientId);
  const currentThread = threads.find((thread) => threadKey(thread.userId, thread.recipientId) === key);
  const nextThread: StoredChatThread = {
    userId,
    recipientId,
    messages: [...(currentThread?.messages ?? fallbackMessages), message],
    updatedAt: new Date().toISOString(),
  };
  const nextThreads = [
    nextThread,
    ...threads.filter((thread) => threadKey(thread.userId, thread.recipientId) !== key),
  ];
  await saveStoredThreads(nextThreads);
  return nextThread.messages;
}
