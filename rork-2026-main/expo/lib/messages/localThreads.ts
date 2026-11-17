import type { ChatMessage } from "@/types/domain";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { checkedLocalMessageStorageKey, localMessageStorageKey, readLocalMessageStorage, withLocalMessageStorageLock, writeLocalMessageStorage } from "@/lib/messages/localMessageStorage";

let mutationChain: Promise<unknown> = Promise.resolve();

// Every conversation shares one storage record, so writes must share one queue.
function withThreadStorage<T>(run: () => Promise<T>): Promise<T> {
  const operation = mutationChain.then(() => withLocalMessageStorageLock(localMessageStorageKey("threads"), run));
  mutationChain = operation.catch(() => undefined);
  return operation;
}

function unreadableThreads(): never {
  throw new Error("Saved messages could not be read. Nothing was deleted.");
}

export type StoredChatThread = {
  userId: string;
  recipientId: string;
  messages: ChatMessage[];
  updatedAt: string;
};

function threadKey(userId: string, recipientId: string) {
  return JSON.stringify([userId, recipientId]);
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function identifier(value: unknown): value is string {
  return nonempty(value) && value.trim() === value;
}

export function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const message = value as Partial<ChatMessage>;
  return identifier(message.id)
    && identifier(message.senderId)
    && typeof message.text === "string"
    // New rows use UTC instants; legacy display labels remain valid and unchanged.
    && nonempty(message.timestamp)
    && typeof message.read === "boolean"
    && (typeof message.conversationId === "undefined" || identifier(message.conversationId))
    && (message.type === "text" || message.type === "voice" || message.type === "image" || message.type === "gif")
    && (typeof message.mediaUri === "undefined" || typeof message.mediaUri === "string")
    && (typeof message.replyTo === "undefined" || identifier(message.replyTo))
    && (typeof message.sharedServiceId === "undefined" || identifier(message.sharedServiceId))
    && (typeof message.sharedServiceName === "undefined" || typeof message.sharedServiceName === "string")
    && (typeof message.sharedServiceImage === "undefined" || typeof message.sharedServiceImage === "string")
    && (typeof message.sharedEventId === "undefined" || identifier(message.sharedEventId))
    && (typeof message.sharedEventName === "undefined" || typeof message.sharedEventName === "string")
    && (typeof message.sharedEventImage === "undefined" || typeof message.sharedEventImage === "string")
    && (typeof message.sharedProfileId === "undefined" || identifier(message.sharedProfileId))
    && (typeof message.sharedProfileName === "undefined" || typeof message.sharedProfileName === "string")
    && (typeof message.sharedProfileImage === "undefined" || typeof message.sharedProfileImage === "string")
    && (typeof message.sharedPostId === "undefined" || identifier(message.sharedPostId))
    && (typeof message.sharedPostName === "undefined" || typeof message.sharedPostName === "string")
    && (typeof message.sharedPostImage === "undefined" || typeof message.sharedPostImage === "string");
}

function isMessageList(value: unknown): value is ChatMessage[] {
  return Array.isArray(value) && value.every(isChatMessage)
    && new Set(value.map(message => message.id)).size === value.length;
}

function isStoredChatThread(value: unknown): value is StoredChatThread {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const thread = value as Partial<StoredChatThread>;
  return identifier(thread.userId)
    && identifier(thread.recipientId)
    && isMessageList(thread.messages)
    && typeof thread.updatedAt === "string"
    && /^\d{4}-\d{2}-\d{2}T/.test(thread.updatedAt)
    && Number.isFinite(Date.parse(thread.updatedAt));
}

async function readStoredThreads() {
  try {
    const { value, raw } = await readLocalMessageStorage(await checkedLocalMessageStorageKey("threads"), parsed => {
      if (!Array.isArray(parsed) || !parsed.every(isStoredChatThread)
        || new Set(parsed.map(thread => threadKey(thread.userId, thread.recipientId))).size !== parsed.length) return unreadableThreads();
      return parsed;
    });
    return { threads: value ?? [], raw };
  } catch {
    return unreadableThreads();
  }

}

async function saveStoredThreads(threads: StoredChatThread[], previous: string | null, assertCurrent: () => void) {
  const key = await checkedLocalMessageStorageKey("threads");
  assertCurrent();
  await writeLocalMessageStorage(key, previous, JSON.stringify(threads), assertCurrent);
}

function withoutQaMessages(messages: ChatMessage[]) {
  return messages.filter(message => !isLocalQaArtifactText(message.id, message.text, message.mediaUri));
}

export async function fetchLocalChatMessages(userId: string, recipientId: string, fallbackMessages: ChatMessage[] = []): Promise<ChatMessage[]> {
  if (!identifier(userId) || !identifier(recipientId) || !isMessageList(fallbackMessages)) return unreadableThreads();
  const fallback = fallbackMessages.map(message => ({ ...message }));
  const { threads } = await withThreadStorage(readStoredThreads);
  const storedThread = threads.find((thread) => threadKey(thread.userId, thread.recipientId) === threadKey(userId, recipientId));
  return withoutQaMessages(storedThread?.messages ?? fallback);
}

export async function fetchLocalChatThreads(userId: string): Promise<StoredChatThread[]> {
  if (!identifier(userId)) return unreadableThreads();
  const { threads } = await withThreadStorage(readStoredThreads);
  return threads
    .filter((thread) => thread.userId === userId)
    .map((thread) => ({ ...thread, messages: withoutQaMessages(thread.messages) }))
    .filter((thread) => thread.messages.length > 0)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export async function markLocalChatMessagesRead(userId: string, recipientId: string, messageIds: string[], isCurrent: () => boolean): Promise<string[]> {
  if (!identifier(userId) || !identifier(recipientId) || !Array.isArray(messageIds) || !messageIds.every(identifier)) return unreadableThreads();
  const requested = new Set(messageIds);
  if (!requested.size) return [];
  return withThreadStorage(async () => {
    const assertCurrent = () => {
      if (!isCurrent()) throw new Error("This account is unavailable.");
    };
    assertCurrent();
    const { threads, raw } = await readStoredThreads();
    assertCurrent();
    const index = threads.findIndex(thread => threadKey(thread.userId, thread.recipientId) === threadKey(userId, recipientId));
    if (index === -1) return [];
    const thread = threads[index];
    const confirmed = new Set(withoutQaMessages(thread.messages)
      .filter(message => requested.has(message.id) && message.senderId !== "me" && !isSameLiveUserId(message.senderId, userId))
      .map(message => message.id));
    if (thread.messages.some(message => confirmed.has(message.id) && !message.read)) {
      // A read receipt changes neither conversation order nor unrelated rows.
      threads[index] = { ...thread, messages: thread.messages.map(message => confirmed.has(message.id) ? { ...message, read: true } : message) };
      assertCurrent();
      await saveStoredThreads(threads, raw, assertCurrent);
      assertCurrent();
    }
    return [...confirmed];
  });
}

export async function appendLocalChatMessage(userId: string, recipientId: string, message: ChatMessage, fallbackMessages: ChatMessage[] = [], isCurrent?: () => boolean) {
  if (!identifier(userId) || !identifier(recipientId) || !isChatMessage(message) || !isMessageList(fallbackMessages)) return unreadableThreads();
  // Snapshot caller-owned values before waiting for an earlier write.
  const pending = { ...message };
  const fallback = fallbackMessages.map((item) => ({ ...item }));
  return withThreadStorage(async () => {
    const assertCurrent = () => {
      if (isCurrent && !isCurrent()) throw new Error("Could not finish this request. It may already be saved. Try again.");
    };
    assertCurrent();
    const { threads, raw } = await readStoredThreads();
    assertCurrent();
    const key = threadKey(userId, recipientId);
    const currentThread = threads.find((thread) => threadKey(thread.userId, thread.recipientId) === key);
    // Display filtering must never remove saved rows during an unrelated send.
    const currentMessages = currentThread?.messages ?? fallback;
    const existing = currentMessages.find(item => item.id === pending.id);
    if (existing) {
      const content = (item: ChatMessage) => JSON.stringify(Object.entries(item)
        .filter(([field, value]) => field !== "read" && value !== undefined)
        .sort(([a], [b]) => a.localeCompare(b)));
      if (content(existing) !== content(pending)) return unreadableThreads();
      // A retry must not move an older message or undo a newer read receipt.
      if (currentThread) return withoutQaMessages(currentMessages);
    }
    if (isLocalQaArtifactText(pending.id, pending.text, pending.mediaUri)) return withoutQaMessages(currentMessages);
    const nextMessages = existing ? currentMessages : [...currentMessages, pending];
    const nextThread: StoredChatThread = {
      ...currentThread,
      userId,
      recipientId,
      messages: nextMessages,
      updatedAt: new Date().toISOString(),
    };
    const nextThreads = [nextThread, ...threads.filter((thread) => threadKey(thread.userId, thread.recipientId) !== key)];
    assertCurrent();
    await saveStoredThreads(nextThreads, raw, assertCurrent);
    assertCurrent();
    return withoutQaMessages(nextThread.messages);
  });
}
