import type { ChatMessage, MessageRequest } from "@/types/domain";
import { appendLocalChatMessage, fetchLocalChatMessages, isChatMessage } from "@/lib/messages/localThreads";
import { toLiveUserId } from "@/lib/api/userIds";
import { checkedLocalMessageStorageKey, localMessageStorageKey, readLocalMessageStorage, withLocalMessageStorageLock, writeLocalMessageStorage } from "@/lib/messages/localMessageStorage";

let mutationChain: Promise<unknown> = Promise.resolve();
type RequestAction = "accept" | "decline";
type Resolution = { action: RequestAction; stage: "prepared" | "completed"; message?: ChatMessage };
type StoredMessageRequest = MessageRequest & { recipientId?: string; resolution?: Resolution };
export type LocalMessageRequest = MessageRequest & { pendingAction?: RequestAction };

interface StoredMessageRequestState {
  version?: 1;
  requests: StoredMessageRequest[];
  seededRecipientIds: string[];
}

export class LocalMessageRequestError extends Error {}

function unreadable(): never {
  throw new LocalMessageRequestError("Saved message requests could not be read. Nothing was deleted.");
}

function assertCurrent(isCurrent: () => boolean) {
  if (!isCurrent()) throw new Error("Could not finish this request. It may already be saved. Try again.");
}

function withRequestStorage<T>(run: () => Promise<T>): Promise<T> {
  const operation = mutationChain.then(() => withLocalMessageStorageLock(localMessageStorageKey("requests"), run));
  mutationChain = operation.catch(() => undefined);
  return operation;
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isRequest(value: unknown): value is MessageRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Partial<MessageRequest>;
  return nonempty(row.id) && nonempty(row.requesterId) && nonempty(row.name)
    && typeof row.avatar === "string" && nonempty(row.message) && nonempty(row.time);
}

function requestKey(request: StoredMessageRequest) {
  return JSON.stringify([request.recipientId ?? null, request.id]);
}

function matchesAcceptedMessage(message: unknown, request: MessageRequest): message is ChatMessage {
  if (!isChatMessage(message) || !nonempty(message.timestamp)) return false;
  const content = Object.fromEntries(Object.entries(message)
    .filter(([key, value]) => key !== "timestamp" && key !== "read" && value !== undefined));
  const expected = { id: `accepted-${request.id}`, senderId: toLiveUserId(request.requesterId), text: request.message, type: "text" };
  return Object.keys(content).length === Object.keys(expected).length
    && Object.entries(expected).every(([key, value]) => content[key] === value);
}

function isStoredRequest(value: unknown): value is StoredMessageRequest {
  if (!isRequest(value)) return false;
  const row = value as StoredMessageRequest;
  if (row.recipientId !== undefined && !nonempty(row.recipientId)) return false;
  if (row.resolution === undefined) return true;
  const resolution = row.resolution;
  return Boolean(nonempty(row.recipientId) && resolution && typeof resolution === "object" && !Array.isArray(resolution)
    && (resolution.stage === "prepared" || resolution.stage === "completed")
    && (resolution.action === "accept" ? matchesAcceptedMessage(resolution.message, row)
      : resolution.action === "decline" && resolution.message === undefined));
}

function normalizeStoredState(value: unknown): StoredMessageRequestState {
  const state: StoredMessageRequestState = Array.isArray(value)
    ? { requests: value, seededRecipientIds: [...new Set(value.map(row => row?.recipientId).filter(nonempty))] }
    : value as StoredMessageRequestState;
  if (!state || typeof state !== "object" || (state.version !== undefined && state.version !== 1)
    || !Array.isArray(state.requests) || !state.requests.every(isStoredRequest)
    || new Set(state.requests.map(requestKey)).size !== state.requests.length
    || !Array.isArray(state.seededRecipientIds) || !state.seededRecipientIds.every(nonempty)
    || new Set(state.seededRecipientIds).size !== state.seededRecipientIds.length) return unreadable();
  return state;
}

async function readStoredMessageRequestState(migrate = true) {
  try {
    const { value, raw } = await readLocalMessageStorage(await checkedLocalMessageStorageKey("requests"), normalizeStoredState, migrate);
    return { state: value ?? { requests: [], seededRecipientIds: [] } as StoredMessageRequestState, raw };
  } catch { return unreadable(); }
}

async function saveState(state: StoredMessageRequestState, previous: string | null, isCurrent: () => boolean) {
  normalizeStoredState(state);
  const key = await checkedLocalMessageStorageKey("requests");
  assertCurrent(isCurrent);
  const next = JSON.stringify({ ...state, version: 1 });
  return writeLocalMessageStorage(key, previous, next, () => assertCurrent(isCurrent));
}

function visibleRequests(state: StoredMessageRequestState, userId: string): LocalMessageRequest[] {
  return state.requests.filter(row => row.recipientId === userId && row.resolution?.stage !== "completed")
    .map(({ id, requesterId, name, avatar, message, time, resolution }) => ({
      id, requesterId, name, avatar, message, time,
      ...(resolution ? { pendingAction: resolution.action } : {}),
    }));
}

export async function fetchLocalMessageRequests(userId: string): Promise<LocalMessageRequest[]> {
  if (!nonempty(userId)) return unreadable();
  return withRequestStorage(async () => visibleRequests((await readStoredMessageRequestState()).state, userId));
}

export type LocalMessageRequestCleanupReview = Readonly<{ count: number; clear: () => Promise<void> }>;

export function reviewCompletedLocalMessageRequests(
  userId: string, isCurrent: () => boolean,
): Promise<LocalMessageRequestCleanupReview> {
  if (!nonempty(userId) || userId.trim() !== userId || userId.length > 256) return unreadable();
  return withRequestStorage(async () => {
    assertCurrent(isCurrent);
    const reviewed = await readStoredMessageRequestState(false);
    assertCurrent(isCurrent);
    const completedForOwner = (row: StoredMessageRequest) => row.recipientId === userId && row.resolution?.stage === "completed";
    const count = reviewed.state.requests.filter(completedForOwner).length;
    let consumed = false;
    return Object.freeze({
      count,
      clear: () => withRequestStorage(async () => {
        assertCurrent(isCurrent);
        const changed = () => { throw new LocalMessageRequestError("Message requests changed. Review them again before removing anything."); };
        if (consumed) return changed();
        const current = await readStoredMessageRequestState(false);
        assertCurrent(isCurrent);
        if (current.raw !== reviewed.raw) return changed();
        // Consume before writing: an uncertain acknowledgement requires a fresh review.
        consumed = true;
        if (count === 0) return;
        await saveState({ ...current.state, requests: current.state.requests.filter(row => !completedForOwner(row)) }, current.raw, isCurrent);
      }),
    });
  });
}

export async function resolveLocalMessageRequest(
  userId: string, request: MessageRequest, action: RequestAction, isCurrent: () => boolean,
): Promise<LocalMessageRequest[]> {
  if (!nonempty(userId) || !isRequest(request) || !["accept", "decline"].includes(action)
    || toLiveUserId(request.requesterId) === toLiveUserId(userId)) return unreadable();
  const expected = { id: request.id, requesterId: request.requesterId, message: request.message };
  assertCurrent(isCurrent);
  return withRequestStorage(async () => {
    assertCurrent(isCurrent);
    const snapshot = await readStoredMessageRequestState();
    const { state } = snapshot;
    assertCurrent(isCurrent);
    const row = state.requests.find(item => item.recipientId === userId && item.id === expected.id);
    if (!row || row.requesterId !== expected.requesterId || row.message !== expected.message
      || (row.resolution && row.resolution.action !== action)) {
      throw new LocalMessageRequestError("This request has changed. Reload requests before continuing.");
    }
    if (row.resolution?.stage === "completed") return visibleRequests(state, userId);

    const recipientId = toLiveUserId(row.requesterId);
    if (!row.resolution) {
      const messages = await fetchLocalChatMessages(userId, recipientId);
      assertCurrent(isCurrent);
      const existing = messages.find(message => message.id === `accepted-${row.id}`);
      if (existing && !matchesAcceptedMessage(existing, row)) return unreadable();
      if (existing && action === "decline") {
        throw new LocalMessageRequestError("This request was already accepted. Accept it to finish opening the conversation.");
      }
      const message: ChatMessage | undefined = action === "accept" ? existing ?? {
        id: `accepted-${row.id}`, senderId: recipientId, text: row.message,
        timestamp: new Date().toISOString(), read: false, type: "text",
      } : undefined;
      // Persist the decision and exact message before touching the separate thread record.
      row.resolution = { action, stage: "prepared", ...(message ? { message } : {}) };
      snapshot.raw = await saveState(state, snapshot.raw, isCurrent);
    }

    if (row.resolution.action === "accept") {
      const messages = await appendLocalChatMessage(userId, recipientId, row.resolution.message!, [], isCurrent);
      assertCurrent(isCurrent);
      const confirmed = messages.find(message => message.id === row.resolution?.message?.id);
      if (!matchesAcceptedMessage(confirmed, row) || confirmed.timestamp !== row.resolution.message?.timestamp) return unreadable();
    }
    row.resolution = { ...row.resolution, stage: "completed" };
    await saveState(state, snapshot.raw, isCurrent);
    return visibleRequests(state, userId);
  });
}
