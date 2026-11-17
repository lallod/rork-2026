import RawStorage from "@react-native-async-storage/async-storage";
import { createLocalEventCoverStorage } from "@/lib/events/localEventCoverStorage";
import { Platform } from "react-native";
import { getChatDraftProject } from "@/lib/messages/chatDraftProject";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

const AsyncStorage = createLocalEventCoverStorage(RawStorage);

type LocalMessageStore = "threads" | "requests" | "attempts";
const project = getChatDraftProject();
const legacyAttemptPrefix = "kurdlove:local-send-attempts:v1:";
const MAX_RECORD_CHARACTERS = 4_000_000;

async function assertAddress(key: string) {
  for (const store of ["threads", "requests"] as const) {
    if (key === localMessageStorageKey(store)) {
      if (await checkedLocalMessageStorageKey(store) !== key) return unreadable();
      return;
    }
  }
  const prefix = "kurdlove:local-send-attempts:v2:";
  if (!key.startsWith(prefix)) return unreadable();
  let parts;
  try { parts = JSON.parse(key.slice(prefix.length)); } catch { return unreadable(); }
  if (!Array.isArray(parts) || parts.length !== 3 || parts[0] !== project
    || await checkedLocalMessageStorageKey("attempts", parts[1], parts[2]) !== key) return unreadable();
}

// The owning store validates its full schema before a lazy same-address migration.
export async function readLocalMessageStorage<T>(key: string, validate: (value: unknown) => T, migrate = true) {
  await assertAddress(key);
  let raw = await AsyncStorage.getItem(key);
  if (raw === null) return { value: null, raw };
  const decoded = await readDraftRecord(key, raw, MAX_RECORD_CHARACTERS);
  const value = validate(JSON.parse(decoded));
  if (migrate && needsDraftEncryption(raw, MAX_RECORD_CHARACTERS)) {
    raw = await writeLocalMessageStorage(key, raw, decoded, () => {}, true);
  }
  return { value, raw };
}

export async function withLocalMessageStorageLock<T>(key: string, run: () => Promise<T>): Promise<T> {
  if (Platform.OS !== "web") return run();
  if (typeof navigator === "undefined" || !navigator.locks?.request) {
    throw new Error("Could not safely access saved messages. Use an updated browser over HTTPS, then try again.");
  }
  // Separate records may be nested (request -> thread), but never the same lock.
  return navigator.locks.request(`kurdlove:local-message-lock:${key}`, { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error("Another tab is using saved messages. Try again in a moment.");
    return run();
  });
}

export async function writeLocalMessageStorage(
  key: string, previous: string | null, next: string, assertCurrent: () => void, recoverAcknowledgement = false,
) {
  if (Platform.OS !== "web") {
    const check = async () => { await assertAddress(key); assertCurrent(); };
    await check();
    let stored: string;
    try { stored = await writeDraftRecord(key, previous, next, MAX_RECORD_CHARACTERS, check, recoverAcknowledgement); }
    catch (error) {
      const message = error && typeof error === "object" && "message" in error ? error.message : null;
      if (message === "Draft changed while saving") {
        throw new Error("Could not verify saved messages. Try again before sending more.");
      }
      if (message === "Draft changed in another window") {
        throw new Error("Saved messages changed in another tab. Reload and try again.");
      }
      throw error;
    }
    assertCurrent();
    return stored;
  }
  if (await AsyncStorage.getItem(key) !== previous) {
    throw new Error("Saved messages changed in another tab. Reload and try again.");
  }
  assertCurrent();
  try { await AsyncStorage.setItem(key, next); }
  catch (error) {
    if (!recoverAcknowledgement) throw error;
    // Some platforms persist a write before losing its acknowledgement.
    try {
      if (await AsyncStorage.getItem(key) === next) { assertCurrent(); return next; }
    } catch { /* Leave the operation unresolved. */ }
    throw new Error("Could not save message. Draft is still here.");
  }
  if (await AsyncStorage.getItem(key) !== next) {
    throw new Error("Could not verify saved messages. Try again before sending more.");
  }
  assertCurrent();
  return next;
}

function unreadable(): never {
  throw new Error("Saved messages could not be read. Nothing was deleted.");
}

function identifier(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256 && value.trim() === value;
}

export function localMessageStorageKey(store: LocalMessageStore, owner?: string, recipient?: string): string {
  if (!project || !["threads", "requests", "attempts"].includes(store)) return unreadable();
  if (store === "attempts") {
    if (!identifier(owner) || !identifier(recipient)) return unreadable();
    return "kurdlove:local-send-attempts:v2:" + JSON.stringify([project, owner, recipient]);
  }
  return `kurdlove:local-message-${store}:v2:` + JSON.stringify([project]);
}

// Addresses alone are enough to quarantine legacy data; do not open its payload.
export async function checkedLocalMessageStorageKey(store: LocalMessageStore, owner?: string, recipient?: string): Promise<string> {
  const key = localMessageStorageKey(store, owner, recipient);
  const keys = await AsyncStorage.getAllKeys();
  const unlinked = keys.some(candidate => {
    if (store !== "attempts") return candidate === (store === "threads" ? "kurdlove_local_chat_threads" : "kurdlove_local_message_requests");
    if (!candidate.startsWith(legacyAttemptPrefix)) return false;
    try {
      const parts: unknown = JSON.parse(candidate.slice(legacyAttemptPrefix.length));
      if (!Array.isArray(parts) || parts.length !== 2 || !parts.every(identifier)) return true;
      return parts[0] === owner && parts[1] === recipient;
    } catch { return true; }
  });
  if (unlinked) return unreadable();
  return key;
}
