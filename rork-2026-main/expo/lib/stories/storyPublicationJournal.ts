import AsyncStorage from "@react-native-async-storage/async-storage";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

export type StoryPublicationRecord = { version: 1 | 2; userId: string; requestId: string; mediaAssetId: string; createdAt: number };
export type StoryRecoveryEntry = { key: string; record: StoryPublicationRecord | null; observedDigest?: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROOT = "kurdlove:story-publication:v1:";
const DELETION_ROOT = "kurdlove:story-deletion:v1:";
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const MAX_RECORD_CHARACTERS = 512_000;
const queues = new Map<string, Promise<unknown>>();
const retired = new Set<string>();
const pending = new Map<string, () => Promise<void>>();
export const STORY_RECOVERY_WINDOW_MS = 24 * 60 * 60 * 1000;

export class StoryRecoveryMarkerError extends Error {
  readonly code = "STORY_RECOVERY_MARKER_UNREADABLE";
  constructor() {
    super("Could not restore story");
    this.name = "StoryRecoveryMarkerError";
  }
}

const fingerprint = (key: string, raw: string) => digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([key, raw]));

function prefix(userId: string) {
  if (typeof userId !== "string" || !uuid.test(userId)) throw new Error("Could not restore story");
  const origin = new URL(process.env.EXPO_PUBLIC_SUPABASE_URL ?? "").origin;
  if (origin === "null") throw new Error("Could not restore story");
  return `${ROOT}${encodeURIComponent(origin)}:${userId}:`;
}

function serial<T>(ownedPrefix: string, run: () => Promise<T>): Promise<T> {
  const operation = (queues.get(ownedPrefix) ?? Promise.resolve()).catch(() => undefined).then(run);
  queues.set(ownedPrefix, operation);
  const release = () => { if (queues.get(ownedPrefix) === operation) queues.delete(ownedPrefix); };
  void operation.then(release, release);
  return operation;
}

function markerKey(ownedPrefix: string) { return DELETION_ROOT + ownedPrefix.slice(ROOT.length, -1); }

async function deleted(ownedPrefix: string) {
  if (retired.has(ownedPrefix)) return true;
  const raw = await AsyncStorage.getItem(markerKey(ownedPrefix));
  if (raw !== null && raw !== DELETED) throw new StoryRecoveryMarkerError();
  return raw === DELETED;
}

async function assertActive(ownedPrefix: string) {
  if (await deleted(ownedPrefix)) throw new Error("Could not restore story");
}

function parse(raw: string | null, userId: string, key: string, ownedPrefix: string): StoryPublicationRecord | null {
  try {
    if (raw !== null && raw.length > MAX_RECORD_CHARACTERS) return null;
    const row = JSON.parse(raw ?? "null") as Partial<StoryPublicationRecord> | null;
    if ((row?.version === 1 || row?.version === 2) && row.userId === userId && typeof row.requestId === "string" && uuid.test(row.requestId)
      && typeof row.mediaAssetId === "string" && uuid.test(row.mediaAssetId)
      && typeof row.createdAt === "number" && Number.isSafeInteger(row.createdAt) && row.createdAt > 0
      && row.createdAt <= Date.now() + 5 * 60 * 1000 && key === ownedPrefix + row.requestId) {
      return { version: row.version, userId, requestId: row.requestId, mediaAssetId: row.mediaAssetId, createdAt: row.createdAt };
    }
  } catch { /* Preserve unreadable entries until the owner explicitly removes them. */ }
  return null;
}

async function assertContext(userId: string, ownedPrefix: string) {
  if (prefix(userId) !== ownedPrefix) throw new Error("Could not restore story");
  await assertActive(ownedPrefix);
  if (prefix(userId) !== ownedPrefix) throw new Error("Could not restore story");
}

async function readStored(userId: string, key: string, ownedPrefix: string) {
  const raw = await AsyncStorage.getItem(key);
  let decoded = raw;
  if (raw !== null) {
    // Key/ciphertext failures are not malformed plaintext disposal authority.
    try { decoded = await readDraftRecord(key, raw, MAX_RECORD_CHARACTERS); }
    catch { throw new Error("Could not restore story"); }
  }
  await assertContext(userId, ownedPrefix);
  return { raw, decoded, record: parse(decoded, userId, key, ownedPrefix) };
}

async function writeStored(userId: string, key: string, ownedPrefix: string, previous: string | null, decoded: string) {
  const check = () => assertContext(userId, ownedPrefix);
  await check();
  try {
    const raw = await writeDraftRecord(key, previous, decoded, MAX_RECORD_CHARACTERS, check, false);
    await check();
    return raw;
  } catch (error) {
    await check();
    const message = error && typeof error === "object" && "message" in error ? error.message : null;
    if (["Draft storage unavailable", "Draft changed in another window", "Draft changed while saving"].includes(String(message))) {
      throw new Error("Could not restore story");
    }
    throw error;
  }
}

async function protectStored(userId: string, key: string, ownedPrefix: string, stored: Awaited<ReturnType<typeof readStored>>) {
  if (stored.record && stored.raw !== null && stored.decoded !== null && needsDraftEncryption(stored.raw, MAX_RECORD_CHARACTERS)) {
    // Keep exact validated legacy bytes, including fields unknown to this version.
    stored.raw = await writeStored(userId, key, ownedPrefix, stored.raw, stored.decoded);
  }
  return stored;
}

export async function readStoryRecovery(userId: string): Promise<StoryRecoveryEntry[]> {
  const ownedPrefix = prefix(userId);
  return serial(ownedPrefix, async () => {
    if (await deleted(ownedPrefix)) return [];
    const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(ownedPrefix) && uuid.test(key.slice(ownedPrefix.length))).sort();
    const entries: StoryRecoveryEntry[] = [];
    for (const key of keys) {
      try {
        const stored = await protectStored(userId, key, ownedPrefix, await readStored(userId, key, ownedPrefix));
        if (stored.raw !== null) {
          entries.push({ key, record: stored.record, ...(!stored.record ? { observedDigest: await fingerprint(key, stored.raw) } : {}) });
        }
      } catch (error) {
        if (await deleted(ownedPrefix)) return [];
        throw error;
      }
    }
    if (await deleted(ownedPrefix)) return [];
    await assertContext(userId, ownedPrefix);
    return entries;
  });
}

export async function retainStoryPublication(userId: string, requestId: string, mediaAssetId: string, version: 1 | 2 = 1): Promise<StoryPublicationRecord> {
  const ownedPrefix = prefix(userId), key = ownedPrefix + requestId;
  const record: StoryPublicationRecord = { version, userId, requestId, mediaAssetId, createdAt: Date.now() };
  if (!parse(JSON.stringify(record), userId, key, ownedPrefix)) throw new Error("Could not restore story");
  return serial(ownedPrefix, async () => {
    await assertActive(ownedPrefix);
    const stored = await readStored(userId, key, ownedPrefix);
    if (stored.raw !== null) {
      const existing = stored.record;
      if (!existing || existing.version !== version || existing.mediaAssetId !== mediaAssetId) throw new Error("Could not restore story");
      await protectStored(userId, key, ownedPrefix, stored);
      await assertContext(userId, ownedPrefix);
      return existing;
    }
    await writeStored(userId, key, ownedPrefix, null, JSON.stringify(record));
    return record;
  });
}

async function requireStored(record: StoryPublicationRecord, ownedPrefix: string, migrate = true) {
  await assertActive(ownedPrefix);
  const key = ownedPrefix + record.requestId;
  const stored = await readStored(record.userId, key, ownedPrefix);
  const current = stored.record;
  if (!current || current.version !== record.version || current.mediaAssetId !== record.mediaAssetId || current.createdAt !== record.createdAt) {
    throw new Error("Could not restore story");
  }
  if (migrate) await protectStored(record.userId, key, ownedPrefix, stored);
  await assertContext(record.userId, ownedPrefix);
  if (await AsyncStorage.getItem(key) !== stored.raw) throw new Error("Could not restore story");
  return stored;
}

export async function requireStoryPublication(record: StoryPublicationRecord) {
  const snapshot = { ...record }, ownedPrefix = prefix(snapshot.userId);
  return serial(ownedPrefix, async () => { await requireStored(snapshot, ownedPrefix); });
}

export function storyUploadPath(record: StoryPublicationRecord) {
  if (record.version !== 2 || !uuid.test(record.userId) || !uuid.test(record.mediaAssetId)) throw new Error("Could not restore story");
  return `${record.userId}/story-${record.mediaAssetId}.jpg`;
}

export async function removeStoryRecoveryEntry(userId: string, entry: StoryRecoveryEntry) {
  const ownedPrefix = prefix(userId), key = entry.key, record = entry.record ? { ...entry.record } : null;
  const observedDigest = entry.observedDigest;
  if (!key.startsWith(ownedPrefix) || !uuid.test(key.slice(ownedPrefix.length))) throw new Error("Could not restore story");
  return serial(ownedPrefix, async () => {
    await assertActive(ownedPrefix);
    let expected: string | null;
    if (record) {
      if (record.userId !== userId || key !== ownedPrefix + record.requestId) throw new Error("Could not restore story");
      expected = (await requireStored(record, ownedPrefix, false)).raw;
    } else {
      // A malformed entry can change while its confirmation dialog is open.
      // Bind removal to the observed bytes without placing those bytes in UI state.
      if (typeof observedDigest !== "string" || !/^[a-f0-9]{64}$/.test(observedDigest)) throw new Error("Could not restore story");
      const stored = await readStored(userId, key, ownedPrefix);
      if (stored.raw === null) return;
      if (stored.record || await fingerprint(key, stored.raw) !== observedDigest) throw new Error("Could not restore story");
      expected = stored.raw;
    }
    await assertContext(userId, ownedPrefix);
    if (await AsyncStorage.getItem(key) !== expected) throw new Error("Could not restore story");
    await AsyncStorage.removeItem(key);
  });
}

export async function clearStoryPublication(record: StoryPublicationRecord) {
  await removeStoryRecoveryEntry(record.userId, { key: prefix(record.userId) + record.requestId, record });
}

async function eraseEntries(ownedPrefix: string) {
  const keys = await AsyncStorage.getAllKeys();
  for (const key of keys) {
    // Unknown keys are retained; only this journal's exact request keys are owned.
    if (!key.startsWith(ownedPrefix) || !uuid.test(key.slice(ownedPrefix.length))) continue;
    try { await AsyncStorage.removeItem(key); }
    catch (error) { if (await AsyncStorage.getItem(key) !== null) throw error; }
  }
}

export function captureStoryRecoveryDeletion(userId: string): () => Promise<void> {
  const ownedPrefix = prefix(userId);
  const remove = async () => {
    retired.add(ownedPrefix);
    pending.set(ownedPrefix, remove);
    await serial(ownedPrefix, async () => {
      const key = markerKey(ownedPrefix);
      try { await AsyncStorage.setItem(key, DELETED); }
      catch (error) { if (await AsyncStorage.getItem(key) !== DELETED) throw error; }
      await eraseEntries(ownedPrefix);
    });
    pending.delete(ownedPrefix);
  };
  return remove;
}

export async function retryStoryRecoveryDeletions(): Promise<boolean> {
  let complete = true;
  for (const retry of pending.values()) { try { await retry(); } catch { complete = false; } }
  for (const key of await AsyncStorage.getAllKeys()) {
    if (!key.startsWith(DELETION_ROOT)) continue;
    const suffix = key.slice(DELETION_ROOT.length), separator = suffix.lastIndexOf(":");
    const project = suffix.slice(0, separator), userId = suffix.slice(separator + 1);
    if (!uuid.test(userId)) continue;
    try {
      const origin = new URL(decodeURIComponent(project)).origin;
      if (origin === "null" || encodeURIComponent(origin) !== project) continue;
      const ownedPrefix = ROOT + suffix + ":";
      await serial(ownedPrefix, async () => {
        const marker = await AsyncStorage.getItem(key);
        if (marker === DELETED) await eraseEntries(ownedPrefix);
        else if (marker !== null) complete = false;
      });
    } catch { complete = false; }
  }
  return complete && pending.size === 0;
}
