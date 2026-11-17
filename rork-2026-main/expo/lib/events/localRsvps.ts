import AsyncStorage from "@react-native-async-storage/async-storage";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

const LOCAL_EVENT_RSVPS_STORAGE_KEY = "kurdlove_local_event_rsvps";
const MAX_CHARACTERS = 2_000_000;

interface LocalEventRsvp {
  userId: string;
  eventId: string;
  isGoing: boolean;
  updatedAt: string;
}

let queue: Promise<unknown> = Promise.resolve();

function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(operation);
  queue = result.catch(() => undefined);
  return result;
}

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error("LOCAL_RSVP_READ_ABORTED");
}

function parseRsvps(raw: string): LocalEventRsvp[] {
  if (raw.length > MAX_CHARACTERS) throw new Error("LOCAL_RSVP_STORE_INVALID");
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("LOCAL_RSVP_STORE_INVALID");
  const identities = new Set<string>();
  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || !validId(item.userId) || !validId(item.eventId) || typeof item.isGoing !== "boolean"
      || typeof item.updatedAt !== "string" || !item.updatedAt.trim() || !Number.isFinite(Date.parse(item.updatedAt))) {
      throw new Error("LOCAL_RSVP_STORE_INVALID");
    }
    const identity = JSON.stringify([item.userId, item.eventId]);
    if (identities.has(identity)) throw new Error("LOCAL_RSVP_DUPLICATE");
    identities.add(identity);
  }
  return parsed;
}

async function assertSnapshot(expected: string | null, signal?: AbortSignal) {
  checkAbort(signal);
  if (await AsyncStorage.getItem(LOCAL_EVENT_RSVPS_STORAGE_KEY) !== expected) throw new Error("LOCAL_RSVP_STORE_CHANGED");
  checkAbort(signal);
}

async function readSnapshot(signal?: AbortSignal) {
  checkAbort(signal);
  const raw = await AsyncStorage.getItem(LOCAL_EVENT_RSVPS_STORAGE_KEY);
  checkAbort(signal);
  const decoded = raw === null ? null : await readDraftRecord(LOCAL_EVENT_RSVPS_STORAGE_KEY, raw, MAX_CHARACTERS);
  const rows = decoded === null ? [] : parseRsvps(decoded);
  await assertSnapshot(raw, signal);
  return { raw, decoded, rows };
}

async function writeSnapshot(expected: string | null, decoded: string, signal?: AbortSignal) {
  parseRsvps(decoded);
  await writeDraftRecord(LOCAL_EVENT_RSVPS_STORAGE_KEY, expected, decoded, MAX_CHARACTERS,
    () => assertSnapshot(expected, signal), false);
  checkAbort(signal);
}

async function migrateSnapshot(snapshot: Awaited<ReturnType<typeof readSnapshot>>, signal?: AbortSignal) {
  if (snapshot.raw !== null && snapshot.decoded !== null && needsDraftEncryption(snapshot.raw, MAX_CHARACTERS)) {
    await writeSnapshot(snapshot.raw, snapshot.decoded, signal);
  }
  checkAbort(signal);
}

export async function fetchLocalEventRsvps(userId: string, signal?: AbortSignal): Promise<Record<string, boolean>> {
  if (!validId(userId)) throw new Error("LOCAL_RSVP_ID_INVALID");
  return serialized(async () => {
    const snapshot = await readSnapshot(signal);
    await migrateSnapshot(snapshot, signal);
    return Object.fromEntries(snapshot.rows.filter((item) => item.userId === userId).map((item) => [item.eventId, item.isGoing]));
  });
}

export async function fetchLocalEventRsvp(userId: string, eventId: string, signal?: AbortSignal): Promise<boolean | null> {
  if (!validId(userId) || !validId(eventId)) throw new Error("LOCAL_RSVP_ID_INVALID");
  const values = await fetchLocalEventRsvps(userId, signal);
  return Object.hasOwn(values, eventId) ? values[eventId] : null;
}

export async function saveLocalEventRsvp(userId: string, eventId: string, isGoing: boolean): Promise<boolean> {
  if (!validId(userId) || !validId(eventId) || typeof isGoing !== "boolean") throw new Error("LOCAL_RSVP_INPUT_INVALID");
  return serialized(async () => {
    const snapshot = await readSnapshot();
    const rows = snapshot.rows;
    const existing = rows.find((item) => item.userId === userId && item.eventId === eventId);
    if (existing?.isGoing === isGoing) {
      await migrateSnapshot(snapshot);
      return isGoing;
    }
    const next: LocalEventRsvp = { ...existing, userId, eventId, isGoing, updatedAt: new Date().toISOString() };
    await writeSnapshot(snapshot.raw, JSON.stringify(existing
      ? rows.map((item) => item === existing ? next : item)
      : [...rows, next]));
    return isGoing;
  });
}
