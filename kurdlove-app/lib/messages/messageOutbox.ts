import RawStorage from "@react-native-async-storage/async-storage";
import { createLocalEventCoverStorage } from "@/lib/events/localEventCoverStorage";
import * as Crypto from "expo-crypto";
import type { SendMessagePayload } from "@/lib/api/social";
import { appendPendingQueueItem, removePendingQueueItem } from "@/lib/messages/messageOutboxQueue";
import { isChatDraftBinding, type ChatDraftBinding } from "@/lib/messages/chatDraftBinding";
import { getApiBaseUrl } from "@/lib/api/client";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

const AsyncStorage = createLocalEventCoverStorage(RawStorage);

export type PendingLiveMessagePayload = Omit<SendMessagePayload, "senderId" | "clientMessageId">;

export type PendingLiveMessage = {
  version: 1;
  userId: string;
  recipientId: string;
  clientMessageId: string;
  payload: PendingLiveMessagePayload;
  fingerprint: string;
  createdAt: string;
  draft?: ChatDraftBinding;
  confirmed?: true;
  apiSendVersion?: 1;
};

type PendingLiveMessageQueue = {
  version: 3;
  project: string;
  items: PendingLiveMessage[];
  stoppedAttemptIds?: string[];
};

const OUTBOX_PREFIX = "kurdlove:message-outbox:v3";
const UNSCOPED_OUTBOX_PREFIX = "kurdlove:message-outbox:v2";
const LEGACY_OUTBOX_PREFIX = "kurdlove:message-outbox:v1";
const usesSupabase = isSupabaseAuthEnabled();
const configuredUrl = (() => {
  try { return usesSupabase ? process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() : getApiBaseUrl(); }
  catch { return null; }
})();
const UNPROVEN_MESSAGE = "Older saved messages could not be linked to this server. They were kept and will not be sent automatically.";
const STOPPED_MESSAGE = "This saved attempt was stopped. Delivery is unknown. Write a different message to avoid sending it twice.";
const MAX_PENDING_MESSAGES_PER_CONVERSATION = 50;
const MAX_QUEUE_CHARACTERS = 2_500_000;
const mutationChains = new Map<string, Promise<void>>();
const DELETION_PREFIX = "kurdlove:message-outbox-deletion:v1:";
const DRAFT_DELETION_PREFIX = "kurdlove:chat-draft-deletion:v1:";
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const retiredAccounts = new Set<string>();
const pendingDeletions = new Map<string, () => Promise<void>>();

function validAccountId(value: unknown): value is string {
  return typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= 256 && !value.includes(":");
}

function projectOrigin(): string {
  try {
    const url = new URL(configuredUrl ?? "");
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password
      || (usesSupabase && url.pathname !== "/") || url.search || url.hash) return unreadableQueue();
    const project = usesSupabase ? url.origin : `api:${url.origin}${url.pathname.replace(/\/$/, "")}`;
    return project.length <= 2048 ? project : unreadableQueue();
  } catch { return unreadableQueue(); }
}

function outboxKey(userId: string, recipientId: string) {
  if (![userId, recipientId].every(validAccountId)) return unreadableQueue();
  return `${OUTBOX_PREFIX}:${JSON.stringify([projectOrigin(), userId, recipientId])}`;
}

function normalizePayload(payload: PendingLiveMessagePayload): PendingLiveMessagePayload {
  return {
    recipientId: payload.recipientId,
    recipientIsSynthetic: payload.recipientIsSynthetic,
    syntheticSourceActivityId: payload.syntheticSourceActivityId,
    text: payload.text,
    sharedServiceId: payload.sharedServiceId,
    sharedServiceName: payload.sharedServiceName,
    sharedServiceImage: payload.sharedServiceImage,
    sharedEventId: payload.sharedEventId,
    sharedEventName: payload.sharedEventName,
    sharedEventImage: payload.sharedEventImage,
    sharedProfileId: payload.sharedProfileId,
    sharedProfileName: payload.sharedProfileName,
    sharedProfileImage: payload.sharedProfileImage,
    sharedPostId: payload.sharedPostId,
    sharedPostName: payload.sharedPostName,
    sharedPostImage: payload.sharedPostImage,
    type: payload.type,
    mediaUri: payload.mediaUri,
    mediaAssetId: payload.mediaAssetId,
    mediaStoragePath: payload.mediaStoragePath,
  };
}

function payloadFingerprint(payload: PendingLiveMessagePayload, draft?: ChatDraftBinding) {
  const normalized = normalizePayload(payload);
  return JSON.stringify(draft ? [normalized, draft.scope, draft.generation, ...(draft.preserveText ? [true] : [])] : normalized);
}

function unreadableQueue(): never {
  throw new Error("Saved messages could not be read. Nothing was deleted.");
}

function parseSaved(raw: string): unknown {
  try { return JSON.parse(raw); } catch { return unreadableQueue(); }
}

function isPayload(value: unknown): value is PendingLiveMessagePayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const payload = value as PendingLiveMessagePayload;
  if (typeof payload.recipientId !== "string" || !payload.recipientId.trim() || typeof payload.text !== "string") return false;
  if (payload.recipientIsSynthetic !== undefined && typeof payload.recipientIsSynthetic !== "boolean") return false;
  if (payload.type !== undefined && !["text", "voice", "image", "gif"].includes(payload.type)) return false;
  return Object.entries(normalizePayload(payload)).every(([key, field]) =>
    key === "recipientIsSynthetic" || field === undefined || typeof field === "string");
}

function isPendingLiveMessage(value: unknown): value is PendingLiveMessage {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PendingLiveMessage>;
  return candidate.version === 1
    && typeof candidate.userId === "string"
    && typeof candidate.recipientId === "string"
    && typeof candidate.clientMessageId === "string"
    && Boolean(candidate.clientMessageId.trim())
    && typeof candidate.fingerprint === "string"
    && typeof candidate.createdAt === "string"
    && Number.isFinite(Date.parse(candidate.createdAt))
    && isPayload(candidate.payload)
    && candidate.payload.recipientId === candidate.recipientId
    && (candidate.draft === undefined || (isChatDraftBinding(candidate.draft, candidate.userId, candidate.recipientId)
      && (JSON.parse(candidate.draft.scope).length === 4 || isChatDraftBinding(candidate.draft, candidate.userId, candidate.recipientId, projectOrigin()))))
    && (candidate.confirmed === undefined || candidate.confirmed === true)
    && (candidate.apiSendVersion === undefined || candidate.apiSendVersion === 1)
    && candidate.fingerprint === payloadFingerprint(candidate.payload, candidate.draft);
}

function isPendingLiveMessageQueue(value: unknown): value is PendingLiveMessageQueue {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PendingLiveMessageQueue>;
  return candidate.version === 3
    && candidate.project === projectOrigin()
    && Array.isArray(candidate.items)
    && candidate.items.every(isPendingLiveMessage);
}

async function serialOutbox<T>(key: string, mutation: () => Promise<T>) {
  const previous = mutationChains.get(key) ?? Promise.resolve();
  const operation = previous.catch(() => undefined).then(mutation);
  const settled = operation.then(() => undefined, () => undefined);
  mutationChains.set(key, settled);
  try {
    return await operation;
  } finally {
    if (mutationChains.get(key) === settled) mutationChains.delete(key);
  }
}

function accountOwner(userId: string) {
  if (!validAccountId(userId)) return unreadableQueue();
  return JSON.stringify([projectOrigin(), userId]);
}

function keyOwner(key: string) {
  const [project, userId] = JSON.parse(key.slice(OUTBOX_PREFIX.length + 1));
  return JSON.stringify([project, userId]);
}

async function accountRetired(owner: string): Promise<boolean> {
  if (retiredAccounts.has(owner)) return true;
  const [project, userId] = JSON.parse(owner);
  // Earlier accepted deletions already left a project-bound draft marker.
  for (const key of [DELETION_PREFIX + owner, DRAFT_DELETION_PREFIX + JSON.stringify(["live", userId, project])]) {
    const raw = await AsyncStorage.getItem(key);
    if (raw === DELETED) retiredAccounts.add(owner);
    else if (raw !== null) return unreadableQueue();
    if (retiredAccounts.has(owner)) return true;
  }
  return false;
}

async function assertOutboxActive(owner: string) {
  if (await accountRetired(owner)) throw new Error("This account is unavailable.");
}

async function withOutboxMutation<T>(key: string, mutation: () => Promise<T>) {
  const owner = keyOwner(key);
  return serialOutbox(key, async () => {
    await assertOutboxActive(owner);
    const result = await mutation();
    await assertOutboxActive(owner);
    return result;
  });
}

async function removeStoredQueue(key: string) {
  try { await AsyncStorage.removeItem(key); }
  catch (error) { if (await AsyncStorage.getItem(key) !== null) throw error; }
  if (await AsyncStorage.getItem(key) !== null) return unreadableQueue();
}

async function writeQueue(key: string, expected: string | null, raw: string, reconcileAcknowledgement = false, isCurrent = () => true) {
  const owner = keyOwner(key);
  const assertCurrent = async () => {
    await assertOutboxActive(owner);
    assertReviewCurrent(isCurrent);
  };
  await assertCurrent();
  try {
    return await writeDraftRecord(key, expected, raw, MAX_QUEUE_CHARACTERS, assertCurrent, reconcileAcknowledgement);
  } finally {
    // Cleanup must also cover a committed write whose encryption/readback acknowledgement failed.
    if (await accountRetired(owner)) {
      await removeStoredQueue(key);
      throw new Error("This account is unavailable.");
    }
  }
}

async function assertNoUnscopedMessages(userId: string, recipientId: string) {
  // Old records have no project identity. Never infer ownership from matching user IDs.
  const unscopedRaw = await AsyncStorage.getItem(`${UNSCOPED_OUTBOX_PREFIX}:${userId}:${recipientId}`);
  if (unscopedRaw !== null) {
    const old = parseSaved(unscopedRaw);
    if (!old || typeof old !== "object" || !("version" in old) || old.version !== 2
      || !("items" in old) || !Array.isArray(old.items)) return unreadableQueue();
    if (old.items.length) throw new Error(UNPROVEN_MESSAGE);
    // An empty v2 marker already retired v1; do not resurrect its stale payload.
  } else if (await AsyncStorage.getItem(`${LEGACY_OUTBOX_PREFIX}:${userId}:${recipientId}`) !== null) {
    throw new Error(UNPROVEN_MESSAGE);
  }
}

function parseScopedQueue(raw: string, userId: string, recipientId: string) {
  if (raw.length > MAX_QUEUE_CHARACTERS) return unreadableQueue();
  const parsed = parseSaved(raw);
  if (!isPendingLiveMessageQueue(parsed)
    || parsed.items.some((item) => item.userId !== userId || item.recipientId !== recipientId)
    || new Set(parsed.items.map((item) => item.clientMessageId)).size !== parsed.items.length) {
    return unreadableQueue();
  }
  const stopped = parsed.stoppedAttemptIds ?? [];
  if ((parsed.stoppedAttemptIds !== undefined && !Array.isArray(parsed.stoppedAttemptIds))
    || !Array.isArray(stopped) || stopped.length > MAX_PENDING_MESSAGES_PER_CONVERSATION
    || new Set(stopped).size !== stopped.length
    || stopped.some(id => typeof id !== "string" || usesSupabase || !parsed.items.some(item =>
      item.clientMessageId === id && !item.confirmed && item.apiSendVersion === undefined))
    || parsed.items.length - stopped.length > MAX_PENDING_MESSAGES_PER_CONVERSATION) return unreadableQueue();
  return parsed;
}

async function readQueueRecord(key: string, raw: string, userId: string, recipientId: string) {
  let text: string;
  try { text = await readDraftRecord(key, raw, MAX_QUEUE_CHARACTERS); }
  catch { return unreadableQueue(); }
  return { queue: parseScopedQueue(text, userId, recipientId), text };
}

function activeItems(queue: PendingLiveMessageQueue) {
  return queue.items.filter(item => !queue.stoppedAttemptIds?.includes(item.clientMessageId));
}

function apiContentFingerprint(payload: PendingLiveMessagePayload) {
  const content = { ...normalizePayload(payload), type: payload.type ?? "text",
    text: payload.text.trim() || (payload.mediaUri && payload.type === "image" ? "Shared an image"
      : payload.mediaUri && payload.type === "voice" ? "Voice message" : payload.sharedPostId ? "Shared a post"
        : payload.sharedProfileId ? "Shared a profile" : payload.sharedEventId ? "Shared an event" : "Shared a service"),
    recipientIsSynthetic: undefined, syntheticSourceActivityId: undefined, mediaAssetId: undefined, mediaStoragePath: undefined };
  // Compare API content, not transport-only metadata or optional-field spelling.
  return JSON.stringify(Object.fromEntries(Object.entries(content).map(([key, value]) =>
    [key, typeof value === "string" ? value.trim() || undefined : value])));
}

function overlapsStoppedAttempt(queue: PendingLiveMessageQueue, payload: PendingLiveMessagePayload, draft?: ChatDraftBinding) {
  const fingerprint = apiContentFingerprint(payload);
  return queue.items.some(item => queue.stoppedAttemptIds?.includes(item.clientMessageId)
    && (apiContentFingerprint(item.payload) === fingerprint
      || (draft && item.draft?.scope === draft.scope && item.draft.generation === draft.generation)));
}

function serializeQueue(queue: PendingLiveMessageQueue) {
  const raw = JSON.stringify(queue);
  if (raw.length > MAX_QUEUE_CHARACTERS) throw new Error("Saved messages take up too much space. Nothing was removed.");
  return raw;
}

async function readPendingQueue(userId: string, recipientId: string) {
  const key = outboxKey(userId, recipientId);
  await assertNoUnscopedMessages(userId, recipientId);
  let raw = await AsyncStorage.getItem(key);

  if (raw !== null) {
    const { queue, text } = await readQueueRecord(key, raw, userId, recipientId);
    // Older API attempts may have committed while their server ignored the attempt ID.
    if (!usesSupabase && activeItems(queue).some(item => !item.confirmed && item.apiSendVersion !== 1)) {
      throw new Error("Some older messages need review before retrying. Your saved messages were kept.");
    }
    if (activeItems(queue).some(item => !item.confirmed && overlapsStoppedAttempt(queue, item.payload, item.draft))) {
      throw new Error(STOPPED_MESSAGE);
    }
    if (needsDraftEncryption(raw, MAX_QUEUE_CHARACTERS)) raw = await writeQueue(key, raw, text, true);
    return { queue, raw };
  }

  return { queue: { version: 3 as const, project: projectOrigin(), items: [] } as PendingLiveMessageQueue, raw };
}

export type UncertainApiMessageReview = Readonly<{
  items: readonly Readonly<{
    clientMessageId: string;
    createdAt: string;
    text: string;
    attachment: boolean;
    sharedContent: boolean;
    stopped: boolean;
  }>[];
}>;

// A review is bound to the exact stored snapshot, not caller-supplied message data.
const uncertainReviews = new WeakMap<UncertainApiMessageReview, { key: string; raw: string }>();

function assertReviewCurrent(isCurrent: () => boolean) {
  if (!isCurrent()) throw new Error("This account is unavailable.");
}

export async function inspectUncertainApiMessages(userId: string, recipientId: string, isCurrent: () => boolean): Promise<UncertainApiMessageReview | null> {
  assertReviewCurrent(isCurrent);
  if (usesSupabase) return null;
  const key = outboxKey(userId, recipientId);
  return withOutboxMutation(key, async () => {
    assertReviewCurrent(isCurrent);
    await assertNoUnscopedMessages(userId, recipientId);
    assertReviewCurrent(isCurrent);
    const raw = await AsyncStorage.getItem(key);
    assertReviewCurrent(isCurrent);
    if (raw === null) return null;
    const { queue } = await readQueueRecord(key, raw, userId, recipientId);
    assertReviewCurrent(isCurrent);
    const uncertain = queue.items.filter(item => !item.confirmed && item.apiSendVersion !== 1);
    if (!uncertain.length) return null;
    const review: UncertainApiMessageReview = Object.freeze({ items: Object.freeze(uncertain.map(item => Object.freeze({
      clientMessageId: item.clientMessageId, createdAt: item.createdAt, text: item.payload.text,
      attachment: Boolean(item.payload.mediaUri || item.payload.mediaAssetId || item.payload.mediaStoragePath || (item.payload.type && item.payload.type !== "text")),
      sharedContent: Boolean(item.payload.sharedServiceId || item.payload.sharedEventId || item.payload.sharedProfileId || item.payload.sharedPostId),
      stopped: Boolean(queue.stoppedAttemptIds?.includes(item.clientMessageId)),
    }))) });
    uncertainReviews.set(review, { key, raw });
    return review;
  });
}

export async function readUncertainApiMessageExport(userId: string, recipientId: string, review: UncertainApiMessageReview, isCurrent: () => boolean): Promise<string> {
  assertReviewCurrent(isCurrent);
  const key = outboxKey(userId, recipientId);
  const snapshot = uncertainReviews.get(review);
  if (usesSupabase || !snapshot || snapshot.key !== key) return unreadableQueue();
  return withOutboxMutation(key, async () => {
    assertReviewCurrent(isCurrent);
    await assertNoUnscopedMessages(userId, recipientId);
    assertReviewCurrent(isCurrent);
    const raw = await AsyncStorage.getItem(key);
    assertReviewCurrent(isCurrent);
    if (raw !== snapshot.raw) throw new Error("Saved messages changed. Reload the review before saving a file.");
    const { text } = await readQueueRecord(key, raw, userId, recipientId);
    assertReviewCurrent(isCurrent);
    return JSON.stringify({ version: 1, kind: "uncertain-message-review", exportedAt: new Date().toISOString(),
      deliveryStatus: "unknown", project: projectOrigin(), userId, recipientId, originalQueue: text }, null, 2);
  });
}

export async function loadPendingLiveMessages(userId: string, recipientId: string) {
  const key = outboxKey(userId, recipientId);
  return withOutboxMutation(key, async () => activeItems((await readPendingQueue(userId, recipientId)).queue));
}

export async function stopUncertainApiMessageAttempts(userId: string, recipientId: string, review: UncertainApiMessageReview, isCurrent: () => boolean) {
  assertReviewCurrent(isCurrent);
  const key = outboxKey(userId, recipientId), snapshot = uncertainReviews.get(review);
  if (usesSupabase || !snapshot || snapshot.key !== key) return unreadableQueue();
  return withOutboxMutation(key, async () => {
    assertReviewCurrent(isCurrent);
    await assertNoUnscopedMessages(userId, recipientId);
    assertReviewCurrent(isCurrent);
    const raw = await AsyncStorage.getItem(key);
    assertReviewCurrent(isCurrent);
    if (raw !== snapshot.raw) throw new Error("Saved messages changed. Reload the review before stopping attempts.");
    const { queue } = await readQueueRecord(key, raw, userId, recipientId);
    assertReviewCurrent(isCurrent);
    const stoppedAttemptIds = queue.items.filter(item => !item.confirmed && item.apiSendVersion !== 1).map(item => item.clientMessageId);
    if (stoppedAttemptIds.length > MAX_PENDING_MESSAGES_PER_CONVERSATION) return unreadableQueue();
    if (stoppedAttemptIds.length === (queue.stoppedAttemptIds?.length ?? 0)) return;
    // Keep originals and the decision in one storage value. Clients with the existing
    // pre-contract guard still see the old attempts and refuse to replay them.
    const next = serializeQueue({ ...queue, stoppedAttemptIds });
    assertReviewCurrent(isCurrent);
    await writeQueue(key, raw, next, true, isCurrent);
    assertReviewCurrent(isCurrent);
  });
}

export async function preparePendingLiveMessage(userId: string, payload: PendingLiveMessagePayload, draft?: ChatDraftBinding) {
  if (!isPayload(payload) || !userId.trim()) return unreadableQueue();
  if (draft !== undefined && !isChatDraftBinding(draft, userId, payload.recipientId, projectOrigin())) return unreadableQueue();
  const binding: ChatDraftBinding | undefined = draft ? { scope: draft.scope, generation: draft.generation, ...(draft.preserveText ? { preserveText: true } : {}) } : undefined;
  const normalizedPayload = normalizePayload(payload);
  const fingerprint = payloadFingerprint(normalizedPayload, binding);
  const key = outboxKey(userId, normalizedPayload.recipientId);
  return withOutboxMutation(key, async () => {
    const { queue: saved, raw: before } = await readPendingQueue(userId, normalizedPayload.recipientId);
    const queue = activeItems(saved);
    if (overlapsStoppedAttempt(saved, normalizedPayload, binding)) throw new Error(STOPPED_MESSAGE);
    // An unbound legacy attempt may already exist on the server. Drain it first;
    // guessing that it belongs to this generation risks duplicate delivery.
    if (binding && queue.some(item => !item.draft && item.fingerprint === payloadFingerprint(normalizedPayload))) {
      throw new Error("A previous message is still pending. Retry it before sending again.");
    }
    const pending: PendingLiveMessage = {
      version: 1,
      userId,
      recipientId: normalizedPayload.recipientId,
      clientMessageId: Crypto.randomUUID(),
      payload: normalizedPayload,
      fingerprint,
      createdAt: new Date().toISOString(),
      ...(!usesSupabase ? { apiSendVersion: 1 as const } : {}),
      ...(binding ? { draft: binding } : {}),
    };
    const appended = appendPendingQueueItem(queue, pending, MAX_PENDING_MESSAGES_PER_CONVERSATION);
    if (!appended.appended) return appended.item;
    const nextQueue: PendingLiveMessageQueue = { ...saved, items: [...saved.items, pending] };
    await writeQueue(key, before, serializeQueue(nextQueue));
    return pending;
  });
}

export async function confirmPendingLiveMessage(userId: string, recipientId: string, clientMessageId: string) {
  const key = outboxKey(userId, recipientId);
  return withOutboxMutation(key, async () => {
    const { queue: saved, raw: before } = await readPendingQueue(userId, recipientId);
    const queue = activeItems(saved);
    const item = queue.find(entry => entry.clientMessageId === clientMessageId);
    if (!item) return unreadableQueue();
    if (item.confirmed) return;
    const next: PendingLiveMessageQueue = {
      ...saved, items: saved.items.map(entry => entry === item ? { ...entry, confirmed: true } : entry),
    };
    const raw = serializeQueue(next);
    await writeQueue(key, before, raw, true);
  });
}

export async function clearPendingLiveMessage(userId: string, recipientId: string, clientMessageId: string) {
  const key = outboxKey(userId, recipientId);
  return withOutboxMutation(key, async () => {
    const { queue: saved, raw: before } = await readPendingQueue(userId, recipientId);
    const queue = activeItems(saved);
    const removed = removePendingQueueItem(queue, clientMessageId);
    if (!removed.removed) return false;
    // Keep an empty project-bound queue as durable completion evidence.
    const nextQueue: PendingLiveMessageQueue = { ...saved, items: saved.items.filter(item => item.clientMessageId !== clientMessageId) };
    await writeQueue(key, before, serializeQueue(nextQueue));
    return true;
  });
}

function ownedQueueKey(key: string, owner: string): boolean {
  if (!key.startsWith(OUTBOX_PREFIX + ":")) return false;
  const address = key.slice(OUTBOX_PREFIX.length + 1);
  try {
    const parts: unknown = JSON.parse(address);
    return Array.isArray(parts) && parts.length === 3 && JSON.stringify(parts) === address
      && validAccountId(parts[1]) && validAccountId(parts[2])
      && JSON.stringify(parts.slice(0, 2)) === owner;
  } catch { return false; }
}

function unresolvedQueueKey(key: string, owner: string): boolean {
  const [project, userId] = JSON.parse(owner);
  if ([UNSCOPED_OUTBOX_PREFIX, LEGACY_OUTBOX_PREFIX].some(prefix => key.startsWith(`${prefix}:${userId}:`))) return true;
  if (!key.startsWith(OUTBOX_PREFIX + ":") || ownedQueueKey(key, owner)) return false;
  try {
    const parts: unknown = JSON.parse(key.slice(OUTBOX_PREFIX.length + 1));
    return Array.isArray(parts) && parts[0] === project && parts[1] === userId;
  } catch { return true; }
}

async function eraseAccountQueues(owner: string) {
  for (const key of await AsyncStorage.getAllKeys()) {
    if (ownedQueueKey(key, owner)) await serialOutbox(key, () => removeStoredQueue(key));
  }
  const remaining = await AsyncStorage.getAllKeys();
  // Unknown/old addresses carry no authority to delete another project's data.
  if (remaining.some(key => ownedQueueKey(key, owner) || unresolvedQueueKey(key, owner))) return unreadableQueue();
}

// Capturing is inert. Only invoke after the server's deletion receipt is validated.
export function captureMessageOutboxDeletion(userId: string): () => Promise<void> {
  const owner = accountOwner(userId);
  const remove = async () => {
    retiredAccounts.add(owner);
    pendingDeletions.set(owner, remove);
    const key = DELETION_PREFIX + owner;
    // Persist before waiting for any in-flight queue mutation.
    try { await AsyncStorage.setItem(key, DELETED); }
    catch (error) { if (await AsyncStorage.getItem(key) !== DELETED) throw error; }
    if (await AsyncStorage.getItem(key) !== DELETED) return unreadableQueue();
    await eraseAccountQueues(owner);
    pendingDeletions.delete(owner);
  };
  return remove;
}

export async function retryMessageOutboxDeletions(): Promise<boolean> {
  let complete = true;
  for (const retry of pendingDeletions.values()) { try { await retry(); } catch { complete = false; } }
  const owners = new Set<string>();
  for (const key of await AsyncStorage.getAllKeys()) {
    const prefix = key.startsWith(DELETION_PREFIX) ? DELETION_PREFIX : key.startsWith(DRAFT_DELETION_PREFIX) ? DRAFT_DELETION_PREFIX : null;
    if (!prefix) continue;
    try {
      const address = key.slice(prefix.length), parts: unknown = JSON.parse(address);
      const draft = prefix === DRAFT_DELETION_PREFIX;
      if (!Array.isArray(parts) || parts.length !== (draft ? 3 : 2) || JSON.stringify(parts) !== address
        || (draft && parts[0] !== "live") || !validAccountId(parts[1])
        || typeof parts[draft ? 2 : 0] !== "string") { complete = false; continue; }
      if (parts[draft ? 2 : 0] !== projectOrigin()) continue;
      const raw = await AsyncStorage.getItem(key);
      if (raw === DELETED) owners.add(accountOwner(parts[1]));
      else if (raw !== null) complete = false;
    } catch { complete = false; }
  }
  for (const owner of owners) {
    retiredAccounts.add(owner);
    try { await eraseAccountQueues(owner); } catch { complete = false; }
  }
  return complete && pendingDeletions.size === 0;
}
