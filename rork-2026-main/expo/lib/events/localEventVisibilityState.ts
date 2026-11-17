import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Event } from "@/types/domain";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

export type LocalEventVisibilityState = Record<string, { status: NonNullable<Event["status"]> }>;

const LOCAL_EVENT_VISIBILITY_STATE_STORAGE_KEY = "kurdlove_local_event_visibility_state";
const MAX_CHARACTERS = 2_000_000;
const EVENT_STATUSES = new Set<NonNullable<Event["status"]>>(["published", "pending", "hidden", "reported"]);
let queue: Promise<unknown> = Promise.resolve();

function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(operation);
  queue = result.catch(() => undefined);
  return result;
}

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function isLocalEventVisibilityState(value: unknown): value is LocalEventVisibilityState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.entries(value).every(([eventId, item]) => (
    validId(eventId)
    && Boolean(item)
    && typeof item === "object"
    && !Array.isArray(item)
    && EVENT_STATUSES.has((item as Partial<{ status: Event["status"] }>).status as NonNullable<Event["status"]>)
  ));
}

function parseState(decoded: string): LocalEventVisibilityState {
  if (decoded.length > MAX_CHARACTERS) throw new Error("LOCAL_EVENT_VISIBILITY_INVALID");
  const parsed: unknown = JSON.parse(decoded);
  if (!isLocalEventVisibilityState(parsed)) throw new Error("LOCAL_EVENT_VISIBILITY_INVALID");
  return parsed;
}

async function assertSnapshot(expected: string | null) {
  if (await AsyncStorage.getItem(LOCAL_EVENT_VISIBILITY_STATE_STORAGE_KEY) !== expected) throw new Error("LOCAL_EVENT_VISIBILITY_CHANGED");
}

async function readSnapshot() {
  const raw = await AsyncStorage.getItem(LOCAL_EVENT_VISIBILITY_STATE_STORAGE_KEY);
  const decoded = raw === null ? null : await readDraftRecord(LOCAL_EVENT_VISIBILITY_STATE_STORAGE_KEY, raw, MAX_CHARACTERS);
  const state = decoded === null ? {} : parseState(decoded);
  await assertSnapshot(raw);
  return { raw, decoded, state };
}

async function writeSnapshot(expected: string | null, decoded: string) {
  parseState(decoded);
  await writeDraftRecord(LOCAL_EVENT_VISIBILITY_STATE_STORAGE_KEY, expected, decoded, MAX_CHARACTERS,
    () => assertSnapshot(expected));
}

async function migrateSnapshot(snapshot: Awaited<ReturnType<typeof readSnapshot>>) {
  if (snapshot.raw !== null && snapshot.decoded !== null && needsDraftEncryption(snapshot.raw, MAX_CHARACTERS)) {
    await writeSnapshot(snapshot.raw, snapshot.decoded);
  }
}

export async function fetchLocalEventVisibilityState(): Promise<LocalEventVisibilityState> {
  return serialized(async () => {
    const snapshot = await readSnapshot();
    await migrateSnapshot(snapshot);
    return snapshot.state;
  });
}

export async function updateLocalEventVisibilityState(eventId: string, status: NonNullable<Event["status"]>) {
  if (!validId(eventId) || !EVENT_STATUSES.has(status)) throw new Error("LOCAL_EVENT_VISIBILITY_INPUT_INVALID");
  return serialized(async () => {
    const snapshot = await readSnapshot();
    const currentState = snapshot.state;
    const existing = Object.hasOwn(currentState, eventId) ? currentState[eventId] : undefined;
    if (existing?.status === status) {
      await migrateSnapshot(snapshot);
      return currentState;
    }
    const nextState = { ...currentState, [eventId]: { ...existing, status } };
    await writeSnapshot(snapshot.raw, JSON.stringify(nextState));
    return nextState;
  });
}
