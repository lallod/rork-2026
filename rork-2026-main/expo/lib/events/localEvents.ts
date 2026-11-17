import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Event } from "@/types/domain";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";
import { withLocalEventStorageLock } from "./localEventStorageLock";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

const LOCAL_EVENTS_STORAGE_KEY = "kurdlove_local_events";
const MAX_CHARACTERS = 2_000_000;

let queue: Promise<unknown> = Promise.resolve();

function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(() => withLocalEventStorageLock(LOCAL_EVENTS_STORAGE_KEY, operation));
  queue = result.catch(() => undefined);
  return result;
}

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function normalizeDedupeText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function getLocalEventDedupeKey(event: Event) {
  return JSON.stringify([
    event.organizerId ?? "",
    normalizeDedupeText(event.title),
    normalizeDedupeText(event.city),
    normalizeDedupeText(event.location),
    event.date,
    event.time,
  ]);
}

function dedupeLocalEvents(events: Event[]) {
  const seenKeys = new Set<string>();
  return events.filter((event) => {
    const key = getLocalEventDedupeKey(event);
    if (seenKeys.has(key)) {
      return false;
    }
    seenKeys.add(key);
    return true;
  });
}

export function isLocalEvent(value: unknown): value is Event {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const event = value as Partial<Event>;
  return validId(event.id)
    && typeof event.title === "string"
    && typeof event.description === "string"
    && typeof event.cover === "string"
    && typeof event.date === "string"
    && typeof event.time === "string"
    && typeof event.location === "string"
    && typeof event.city === "string"
    && typeof event.attendees === "number" && Number.isSafeInteger(event.attendees) && event.attendees >= 0
    && typeof event.maxAttendees === "number" && Number.isSafeInteger(event.maxAttendees) && event.maxAttendees >= 0
    && typeof event.organizer === "string"
    && typeof event.organizerAvatar === "string"
    && typeof event.category === "string"
    && typeof event.isRsvp === "boolean"
    && typeof event.price === "string"
    && (typeof event.organizerId === "undefined" || validId(event.organizerId))
    && (typeof event.startsAt === "undefined" || (typeof event.startsAt === "string" && Number.isFinite(Date.parse(event.startsAt))))
    && (typeof event.saved === "undefined" || typeof event.saved === "boolean")
    && (typeof event.isSynthetic === "undefined" || typeof event.isSynthetic === "boolean")
    && (typeof event.syntheticDisclosure === "undefined" || typeof event.syntheticDisclosure === "string")
    && (typeof event.status === "undefined" || event.status === "published" || event.status === "pending" || event.status === "hidden" || event.status === "reported");
}

function parseLocalEvents(raw: string): Event[] {
  if (raw.length > MAX_CHARACTERS) throw new Error("LOCAL_EVENTS_STORE_INVALID");
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every(isLocalEvent)) {
    throw new Error("LOCAL_EVENTS_STORE_INVALID");
  }
  const ids = new Set<string>();
  for (const event of parsed) {
    if (ids.has(event.id)) throw new Error("LOCAL_EVENTS_DUPLICATE_ID");
    ids.add(event.id);
  }
  return parsed;
}

async function readSnapshot() {
  const raw = await AsyncStorage.getItem(LOCAL_EVENTS_STORAGE_KEY);
  const decoded = raw === null ? null : await readDraftRecord(LOCAL_EVENTS_STORAGE_KEY, raw, MAX_CHARACTERS);
  const events = decoded === null ? [] : parseLocalEvents(decoded);
  await assertSnapshot(raw);
  return { raw, decoded, events };
}

async function assertSnapshot(expected: string | null) {
  if (await AsyncStorage.getItem(LOCAL_EVENTS_STORAGE_KEY) !== expected) throw new Error("LOCAL_EVENTS_STORE_CHANGED");
}

async function writeSnapshot(expected: string | null, decoded: string) {
  parseLocalEvents(decoded);
  await writeDraftRecord(LOCAL_EVENTS_STORAGE_KEY, expected, decoded, MAX_CHARACTERS, () => assertSnapshot(expected));
}

async function migrateSnapshot(snapshot: Awaited<ReturnType<typeof readSnapshot>>) {
  if (snapshot.raw !== null && snapshot.decoded !== null && needsDraftEncryption(snapshot.raw, MAX_CHARACTERS)) {
    await writeSnapshot(snapshot.raw, snapshot.decoded);
  }
}

async function readLocalEvents(): Promise<Event[]> {
  const snapshot = await readSnapshot();
  await migrateSnapshot(snapshot);
  return snapshot.events;
}

export async function fetchLocalEvents(): Promise<Event[]> {
  return serialized(async () => {
    const events = await readLocalEvents();
    return dedupeLocalEvents(events.filter((event) => !isLocalQaArtifactText(event.id, event.title, event.description)));
  });
}

// Cleanup must include hidden, duplicate and QA rows, not the filtered display list.
export async function fetchLocalEventCoverReferences(): Promise<string[]> {
  return serialized(async () => (await readLocalEvents()).map(event => event.cover));
}

export async function fetchLocalEvent(eventId: string): Promise<Event | undefined> {
  if (!validId(eventId)) throw new Error("LOCAL_EVENTS_ID_INVALID");
  return serialized(async () => {
    const events = await readLocalEvents();
    return events.find((event) => event.id === eventId);
  });
}

export async function prependLocalEvent(event: Event) {
  if (!isLocalEvent(event) || !validId(event.organizerId)) throw new Error("LOCAL_EVENTS_INPUT_INVALID");
  // Snapshot before waiting in the queue so callers cannot mutate the pending operation.
  const snapshot = parseLocalEvents(JSON.stringify([event]))[0];
  return serialized(async () => {
    const stored = await readSnapshot();
    const currentEvents = stored.events;
    const existing = currentEvents.find((item) => item.id === snapshot.id);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(snapshot)) throw new Error("LOCAL_EVENTS_ID_CONFLICT");
      await migrateSnapshot(stored);
      return currentEvents;
    }
    const nextEvents = [snapshot, ...currentEvents];
    await writeSnapshot(stored.raw, JSON.stringify(nextEvents));
    return nextEvents;
  });
}

export async function removeLocalEvent(eventId: string, ownerId: string) {
  if (!validId(eventId) || !validId(ownerId)) throw new Error("LOCAL_EVENTS_ID_INVALID");
  return serialized(async () => {
    const stored = await readSnapshot();
    const currentEvents = stored.events;
    const event = currentEvents.find((item) => item.id === eventId);
    if (!event || event.organizerId !== ownerId) throw new Error("LOCAL_EVENTS_REMOVAL_UNCONFIRMED");
    const nextEvents = currentEvents.filter((item) => item.id !== eventId);
    await writeSnapshot(stored.raw, JSON.stringify(nextEvents));
    return nextEvents;
  });
}
