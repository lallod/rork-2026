import RawStorage from "@react-native-async-storage/async-storage";
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { toByteArray } from "base64-js";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import type { Event } from "@/types/domain";
import { isLocalEvent } from "./localEvents";
import { LocalEventStorageAccessError, withLocalEventStorageLock } from "./localEventStorageLock";
import { createLocalEventCoverStorage } from "@/lib/events/localEventCoverStorage";

const AsyncStorage = createLocalEventCoverStorage(RawStorage);

export type LocalEventRecovery = { version: 1; ownerId: string; project: string; createdAt: number; dateInput: string; timeInput: string; event: Event };
const PREFIX = "kurdlove.event-recovery.v1";
const MAX_RECORD_BYTES = 7 * 1024 * 1024 + 32768;
const REMOVED = JSON.stringify({ version: 1, removed: true });
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const options = { keychainService: PREFIX, keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const queues = new Map<string, Promise<unknown>>();
const storageKeys = new Map<string, Promise<string>>();
const deletedAccounts = new Set<string>();
const pendingDeletions = new Map<string, () => Promise<void>>();
const eventKeys = new Set(["id", "title", "description", "cover", "startsAt", "date", "time", "location", "city", "attendees", "maxAttendees", "organizerId", "organizer", "organizerAvatar", "category", "isRsvp", "price", "status"]);
const failure = () => new Error("Could not restore event draft");

export class InvalidLocalEventRecoveryError extends Error {
  constructor() { super("Could not restore event draft"); this.name = "InvalidLocalEventRecoveryError"; }
}

export class LocalEventRecoveryAccessError extends Error {
  constructor() { super("Could not restore event draft"); this.name = "LocalEventRecoveryAccessError"; }
}

function context(ownerId: string) {
  if (typeof ownerId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(ownerId)) throw failure();
  const configured = process.env.EXPO_PUBLIC_SUPABASE_URL;
  let project: string;
  try { project = configured ? new URL(configured).origin : "kurdlove-local"; } catch { throw failure(); }
  return { ownerId, project, identity: JSON.stringify([PREFIX, project, ownerId]) };
}

function parse(raw: string, scope: ReturnType<typeof context>): LocalEventRecovery {
  if (new TextEncoder().encode(raw).byteLength > MAX_RECORD_BYTES) throw failure();
  const row = JSON.parse(raw) as LocalEventRecovery;
  if (!row || Array.isArray(row) || row.version !== 1 || row.ownerId !== scope.ownerId || row.project !== scope.project
    || Object.keys(row).some(key => !["version", "ownerId", "project", "createdAt", "dateInput", "timeInput", "event"].includes(key))
    || !Number.isSafeInteger(row.createdAt) || row.createdAt <= 0 || row.createdAt > Date.now() + 300000
    || !/^\d{4}-\d{2}-\d{2}$/.test(row.dateInput) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.timeInput)
    || !Number.isFinite(Date.parse(row.dateInput + "T" + row.timeInput)) || !isLocalEvent(row.event)
    || new Date(row.dateInput + "T00:00:00Z").toISOString().slice(0, 10) !== row.dateInput
    || row.event.organizerId !== scope.ownerId || !/^local-event-[a-zA-Z0-9-]{1,128}$/.test(row.event.id)
    || row.event.status !== "published" || !row.event.startsAt || Object.keys(row.event).some(key => !eventKeys.has(key))
    || !row.event.title.trim() || row.event.title.length > 160 || !row.event.description.trim() || row.event.description.length > 4000
    || !row.event.city.trim() || row.event.city.length > 160 || !validCover(row.event.cover)
    || row.event.maxAttendees < 1 || row.event.maxAttendees > 10000) throw failure();
  if (new TextEncoder().encode(JSON.stringify({ ...row, event: { ...row.event, cover: "" } })).byteLength > 32768) throw failure();
  return row;
}

function validCover(cover: string) {
  if (!cover.startsWith("data:")) return cover.length <= 4000;
  // The web image picker can return an inline image instead of a temporary URI.
  const base64 = /^data:image\/(?:jpeg|jpg|png|webp);base64,([a-zA-Z0-9+/]*={0,2})$/.exec(cover)?.[1];
  if (!base64 || base64.length % 4 !== 0) return false;
  const bytes = base64.length * 3 / 4 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
  return bytes > 0 && bytes <= 5 * 1024 * 1024;
}

function serialKey<T>(key: string, run: () => Promise<T>): Promise<T> {
  const operation = (queues.get(key) ?? Promise.resolve()).catch(() => undefined)
    .then(() => withLocalEventStorageLock(key, run)).catch(error => {
      if (error instanceof InvalidLocalEventRecoveryError) throw error;
      if (error instanceof LocalEventStorageAccessError) throw new LocalEventRecoveryAccessError();
      throw failure();
    });
  queues.set(key, operation);
  const release = () => { if (queues.get(key) === operation) queues.delete(key); };
  void operation.then(release, release);
  return operation;
}

async function serialScope<T>(scope: ReturnType<typeof context>, run: (scope: ReturnType<typeof context>, key: string) => Promise<T>): Promise<T> {
  // Share key derivation so async hashing cannot reorder same-owner operations.
  let pendingKey = storageKeys.get(scope.identity);
  if (!pendingKey) {
    pendingKey = digestStringAsync(CryptoDigestAlgorithm.SHA256, scope.identity).then(hash => `${PREFIX}.${hash}`);
    storageKeys.set(scope.identity, pendingKey);
    const captured = pendingKey;
    void pendingKey.catch(() => { if (storageKeys.get(scope.identity) === captured) storageKeys.delete(scope.identity); });
  }
  const key = await pendingKey;
  return serialKey(key, () => run(scope, key));
}

function serial<T>(ownerId: string, run: (scope: ReturnType<typeof context>, key: string) => Promise<T>): Promise<T> {
  return serialScope(context(ownerId), run);
}

async function plaintext(scope: ReturnType<typeof context>, key: string): Promise<string | null> {
  if (await accountDeleted(key)) return null;
  const raw = await AsyncStorage.getItem(key);
  if (raw === null || raw === REMOVED || raw === DELETED) return null;
  if (raw.length > Math.ceil(MAX_RECORD_BYTES / 3) * 4 + 1024) throw new InvalidLocalEventRecoveryError();
  if (Platform.OS === "web") return raw;
  if (!await SecureStore.isAvailableAsync()) throw failure();
  let envelope: { version?: unknown; combined?: unknown } | null;
  try { envelope = JSON.parse(raw); } catch { throw new InvalidLocalEventRecoveryError(); }
  if (envelope?.version !== 1 || typeof envelope.combined !== "string" || Object.keys(envelope).length !== 2) throw new InvalidLocalEventRecoveryError();
  const secret = await SecureStore.getItemAsync(key + ".key", options);
  if (!secret) throw failure();
  const bytes = await aesDecryptAsync(AESSealedData.fromCombined(toByteArray(envelope.combined)), await AESEncryptionKey.import(secret, "hex"), {
    additionalData: new TextEncoder().encode(scope.identity),
  });
  return new TextDecoder().decode(bytes);
}

async function accountDeleted(key: string): Promise<boolean> {
  const marker = await AsyncStorage.getItem(key + ".deleted");
  if (marker !== null && marker !== DELETED) throw new InvalidLocalEventRecoveryError();
  return marker === DELETED;
}

async function write(key: string, value: string, references?: readonly string[]) {
  try {
    if (references) await AsyncStorage.setItemWithCoverReferences(key, value, references);
    else await AsyncStorage.setItem(key, value);
  }
  catch (error) { if (await AsyncStorage.getItem(key) !== value) throw error; }
}

export async function readLocalEventRecovery(ownerId: string): Promise<LocalEventRecovery | null> {
  return serial(ownerId, async (scope, key) => {
    if (deletedAccounts.has(scope.identity)) return null;
    const raw = await plaintext(scope, key);
    if (raw === null) return null;
    try { return parse(raw, scope); } catch { throw new InvalidLocalEventRecoveryError(); }
  });
}

export async function retainLocalEventRecovery(ownerId: string, event: Event, dateInput: string, timeInput: string): Promise<LocalEventRecovery> {
  const scope = context(ownerId);
  const snapshot = parse(JSON.stringify({ version: 1, ownerId, project: scope.project, createdAt: Date.now(), dateInput, timeInput, event }), scope);
  return serial(ownerId, async (scope, key) => {
    if (deletedAccounts.has(scope.identity) || await accountDeleted(key) || await AsyncStorage.getItem(key) === DELETED) throw failure();
    const stored = await plaintext(scope, key);
    if (stored !== null) {
      const existing = parse(stored, scope);
      if (JSON.stringify(existing.event) !== JSON.stringify(snapshot.event) || existing.dateInput !== dateInput || existing.timeInput !== timeInput) throw failure();
      return existing;
    }
    const raw = JSON.stringify(snapshot);
    if (Platform.OS === "web") await write(key, raw);
    else {
      if (!await SecureStore.isAvailableAsync()) throw failure();
      const savedKey = await SecureStore.getItemAsync(key + ".key", options);
      const secret = savedKey ? await AESEncryptionKey.import(savedKey, "hex") : await AESEncryptionKey.generate();
      if (!savedKey) await SecureStore.setItemAsync(key + ".key", await secret.encoded("hex"), options);
      const sealed = await aesEncryptAsync(new TextEncoder().encode(raw), secret, { additionalData: new TextEncoder().encode(scope.identity) });
      await write(key, JSON.stringify({ version: 1, combined: await sealed.combined("base64") }), [snapshot.event.cover, snapshot.event.organizerAvatar]);
    }
    return snapshot;
  });
}

// Capture the project before the network request. Invoke only after an accepted
// account-deletion receipt, never for logout or a local moderation request.
export function captureLocalEventRecoveryDeletion(ownerId: string): () => Promise<void> {
  const scope = context(ownerId);
  const remove = async () => {
    deletedAccounts.add(scope.identity);
    pendingDeletions.set(scope.identity, remove);
    await serialScope(scope, async (_scope, key) => {
      // Separate from the payload so a writer in another runtime cannot erase
      // the deletion decision by completing an older payload write.
      await write(key + ".deleted", DELETED);
      await write(key, DELETED);
      if (Platform.OS !== "web") await SecureStore.deleteItemAsync(key + ".key", options);
    });
    pendingDeletions.delete(scope.identity);
  };
  return remove;
}

export async function retryLocalEventRecoveryDeletions(): Promise<boolean> {
  let complete = true;
  for (const retry of pendingDeletions.values()) {
    try { await retry(); } catch { complete = false; }
  }
  const keys = await AsyncStorage.getAllKeys();
  for (const markerKey of keys) {
    if (!markerKey.startsWith(PREFIX + ".") || !/^[a-f0-9]{64}\.deleted$/.test(markerKey.slice(PREFIX.length + 1))) continue;
    const key = markerKey.slice(0, -".deleted".length);
    try {
      await serialKey(key, async () => {
        if (!await accountDeleted(key)) return;
        await write(key, DELETED);
        if (Platform.OS !== "web") await SecureStore.deleteItemAsync(key + ".key", options);
      });
    } catch { complete = false; }
  }
  return complete && pendingDeletions.size === 0;
}

export async function clearLocalEventRecovery(ownerId: string, expectedEvent: Event): Promise<void> {
  const expected = JSON.stringify(expectedEvent);
  if (expectedEvent.organizerId !== ownerId) throw failure();
  return serial(ownerId, async (scope, key) => {
    const stored = await plaintext(scope, key);
    if (stored === null) return;
    if (JSON.stringify(parse(stored, scope).event) !== expected) throw failure();
    await write(key, REMOVED);
    // The encrypted payload is gone even if the device key cleanup cannot complete.
    if (Platform.OS !== "web") { try { await SecureStore.deleteItemAsync(key + ".key", options); } catch { /* Retry can reuse the device-bound key; no draft remains. */ } }
  });
}
