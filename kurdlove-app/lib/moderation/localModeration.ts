import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import type { ModerationItem } from "@/types/domain";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";
import { getChatDraftProject } from "@/lib/messages/chatDraftProject";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";
import { createLocalEventCoverStorage } from "@/lib/events/localEventCoverStorage";

const project = getChatDraftProject();
const MAX_MODERATION_CHARACTERS = 2_000_000;
const coverStorage = createLocalEventCoverStorage(AsyncStorage);
const legacyKey = "kurdlove_local_moderation_queue";
const categories = new Set(["profile", "post", "comment", "question", "answer", "event", "message", "conversation", "service", "service_review", "story"]);
const statuses = new Set(["open", "in_review", "resolved", "dismissed"]);
const fields = ["id", "category", "title", "reason", "reportedBy", "reportedAt", "severity", "status", "target"] as const;
let mutationChain: Promise<unknown> = Promise.resolve();

export class LocalModerationStorageError extends Error {}

function unreadable(): never {
  throw new LocalModerationStorageError("Could not read saved requests. Nothing was changed.");
}

function assertCurrent(isCurrent: () => boolean) {
  if (!isCurrent()) throw new LocalModerationStorageError("Could not finish this request. It may already be saved. Try again.");
}

function identifier(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256 && value.trim() === value;
}

function isModerationItem(value: unknown): value is ModerationItem {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as ModerationItem;
  return fields.every((field) => typeof item[field] === "string" && item[field].trim().length > 0)
    && identifier(item.id) && identifier(item.target) && categories.has(item.category)
    && statuses.has(item.status) && ["low", "medium", "high"].includes(item.severity);
}

export function localModerationStorageKey(ownerId: string): string {
  if (!project || !identifier(ownerId)) return unreadable();
  return "kurdlove:local-moderation:v2:" + JSON.stringify([project, ownerId]);
}

async function checkedKey(ownerId: string) {
  const key = localModerationStorageKey(ownerId);
  // A display name in an older shared queue is not proof of account/project ownership.
  if ((await AsyncStorage.getAllKeys()).includes(legacyKey)) {
    throw new LocalModerationStorageError("Older requests on this device could not be linked to this account. Nothing was changed.");
  }
  return key;
}

function parse(decoded: string, ownerId: string) {
  try {
    if (decoded.length > MAX_MODERATION_CHARACTERS) return unreadable();
    const data = JSON.parse(decoded);
    if (data?.version !== 1 || data.project !== project || data.ownerId !== ownerId || !Array.isArray(data.items)
      || !data.items.every(isModerationItem) || new Set(data.items.map((item: ModerationItem) => item.id)).size !== data.items.length) return unreadable();
    return data as Record<string, unknown> & { items: ModerationItem[] };
  } catch { return unreadable(); }
}

async function read(ownerId: string) {
  const key = await checkedKey(ownerId);
  const raw = await AsyncStorage.getItem(key);
  if (raw === null) return { key, raw, decoded: null, data: null, items: [] as ModerationItem[] };
  let decoded: string;
  try { decoded = await readDraftRecord(key, raw, MAX_MODERATION_CHARACTERS); }
  catch { return unreadable(); }
  const data = parse(decoded, ownerId);
  if (await AsyncStorage.getItem(key) !== raw) return unreadable();
  return { key, raw, decoded, data, items: data.items };
}

async function write(ownerId: string, stored: Awaited<ReturnType<typeof read>>, decoded: string, isCurrent: () => boolean) {
  parse(decoded, ownerId);
  try {
    const raw = await writeDraftRecord(stored.key, stored.raw, decoded, MAX_MODERATION_CHARACTERS, async () => {
      await checkedKey(ownerId);
      assertCurrent(isCurrent);
      if (await AsyncStorage.getItem(stored.key) !== stored.raw) return unreadable();
      assertCurrent(isCurrent);
    }, false);
    assertCurrent(isCurrent);
    return raw;
  } catch (error) {
    if (error instanceof LocalModerationStorageError) throw error;
    throw new LocalModerationStorageError("Could not confirm this request was saved on this device. Try again.");
  }
}

async function migrate(ownerId: string, stored: Awaited<ReturnType<typeof read>>, isCurrent: () => boolean) {
  if (stored.raw !== null && stored.decoded !== null && needsDraftEncryption(stored.raw, MAX_MODERATION_CHARACTERS)) {
    await write(ownerId, stored, stored.decoded, isCurrent);
  }
  assertCurrent(isCurrent);
}

function withStorage<T>(operation: () => Promise<T>): Promise<T> {
  const run = async () => {
    if (Platform.OS !== "web") return operation();
    if (typeof navigator === "undefined" || !navigator.locks?.request) {
      throw new LocalModerationStorageError("Could not safely access demo requests. Use an updated browser over HTTPS, then try again.");
    }
    // All current-build readers, writers and cleanup share this origin-wide lock.
    return navigator.locks.request("kurdlove:local-moderation:storage", { ifAvailable: true }, async (lock) => {
      if (!lock) throw new LocalModerationStorageError("Could not access demo requests: another tab is using them. Try again.");
      return operation();
    });
  };
  const task = mutationChain.then(run, run);
  mutationChain = task.catch(() => undefined);
  return task;
}

function visible(items: ModerationItem[]) {
  return items.filter((item) => !isLocalQaArtifactText(item.id, item.title, item.reason, item.reportedBy, item.target));
}

export function fetchLocalModerationItems(ownerId: string): Promise<ModerationItem[]> {
  return withStorage(async () => {
    const stored = await read(ownerId);
    await migrate(ownerId, stored, () => true);
    return visible(stored.items);
  });
}

function dedupeKey(item: ModerationItem) {
  return JSON.stringify([item.category, item.target, item.title.trim().toLowerCase(), item.reason.trim().toLowerCase(), item.reportedBy.trim().toLowerCase()]);
}

export async function appendLocalModerationItem(ownerId: string, item: ModerationItem, isCurrent: () => boolean): Promise<void> {
  assertCurrent(isCurrent);
  localModerationStorageKey(ownerId);
  if (!isModerationItem(item) || item.status !== "open") return unreadable();
  const snapshot = { ...item };
  return withStorage(async () => {
    assertCurrent(isCurrent);
    const stored = await read(ownerId);
    assertCurrent(isCurrent);
    const sameId = stored.items.find((previous) => previous.id === snapshot.id);
    if (sameId && !fields.every((field) => sameId[field] === snapshot[field])) return unreadable();
    if (sameId || stored.items.some((previous) => dedupeKey(previous) === dedupeKey(snapshot))) {
      await migrate(ownerId, stored, isCurrent);
      return;
    }

    const encoded = JSON.stringify({ ...stored.data, version: 1, project, ownerId, items: [snapshot, ...stored.items] });
    await checkedKey(ownerId);
    assertCurrent(isCurrent);
    // Detect non-cooperating/older writers; this comparison is not a storage transaction.
    if (await AsyncStorage.getItem(stored.key) !== stored.raw) return unreadable();
    assertCurrent(isCurrent);
    await write(ownerId, stored, encoded, isCurrent);
  });
}

export type LocalModerationCleanupReview = Readonly<{ count: number; clear: () => Promise<void> }>;

export function reviewLocalModerationCleanup(ownerId: string, isCurrent: () => boolean): Promise<LocalModerationCleanupReview> {
  return withStorage(async () => {
    assertCurrent(isCurrent);
    const reviewed = await read(ownerId);
    assertCurrent(isCurrent);
    let completed = false;
    // Keep the exact bytes private. A caller cannot alter the reviewed scope or count.
    return Object.freeze({
      count: reviewed.items.length,
      clear: () => withStorage(async () => {
        assertCurrent(isCurrent);
        if (completed) throw new LocalModerationStorageError("Demo requests changed. Review them again before removing anything.");
        const current = await read(ownerId);
        assertCurrent(isCurrent);
        if (current.raw !== null && current.raw !== reviewed.raw) {
          throw new LocalModerationStorageError("Demo requests changed. Review them again before removing anything.");
        }
        await checkedKey(ownerId);
        assertCurrent(isCurrent);
        if (await AsyncStorage.getItem(reviewed.key) !== current.raw) {
          throw new LocalModerationStorageError("Demo requests changed. Review them again before removing anything.");
        }
        assertCurrent(isCurrent);
        if (current.raw !== null) await coverStorage.removeItemWithGuard(reviewed.key, async () => {
          // Recheck the reviewed bytes/account after waiting for the native cover lock.
          await checkedKey(ownerId);
          assertCurrent(isCurrent);
          if (await AsyncStorage.getItem(reviewed.key) !== current.raw) {
            throw new LocalModerationStorageError("Demo requests changed. Review them again before removing anything.");
          }
          assertCurrent(isCurrent);
        });
        assertCurrent(isCurrent);
        if (await AsyncStorage.getItem(reviewed.key) !== null) {
          throw new LocalModerationStorageError("Could not confirm demo requests were removed. Review the saved requests again.");
        }
        assertCurrent(isCurrent);
        completed = true;
      }),
    });
  });
}
