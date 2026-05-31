import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Event } from "@/mocks/events";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_EVENTS_STORAGE_KEY = "kurdlove_local_events";

function normalizeDedupeText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function getLocalEventDedupeKey(event: Event) {
  return [
    event.organizerId ?? "",
    normalizeDedupeText(event.title),
    normalizeDedupeText(event.city),
    normalizeDedupeText(event.location),
    event.date,
    event.time,
  ].join("|");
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

function isLocalEvent(value: unknown): value is Event {
  if (!value || typeof value !== "object") {
    return false;
  }

  const event = value as Partial<Event>;
  return typeof event.id === "string"
    && typeof event.title === "string"
    && typeof event.description === "string"
    && typeof event.cover === "string"
    && typeof event.date === "string"
    && typeof event.time === "string"
    && typeof event.location === "string"
    && typeof event.city === "string"
    && typeof event.attendees === "number"
    && typeof event.maxAttendees === "number"
    && typeof event.organizer === "string"
    && typeof event.organizerAvatar === "string"
    && typeof event.category === "string"
    && typeof event.isRsvp === "boolean"
    && typeof event.price === "string"
    && (typeof event.organizerId === "undefined" || typeof event.organizerId === "string")
    && (typeof event.status === "undefined" || event.status === "published" || event.status === "hidden" || event.status === "reported");
}

async function readLocalEvents(): Promise<Event[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_EVENTS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isLocalEvent)) {
      return parsed;
    }
  } catch {
    return [];
  }

  return [];
}

export async function fetchLocalEvents(): Promise<Event[]> {
  const events = await readLocalEvents();
  return dedupeLocalEvents(events.filter((event) => !isLocalQaArtifactText(event.id, event.title, event.description)));
}

export async function fetchLocalEventsForWrite(): Promise<Event[]> {
  return readLocalEvents();
}

export async function fetchLocalEvent(eventId: string): Promise<Event | undefined> {
  const events = await readLocalEvents();
  return events.find((event) => event.id === eventId);
}

export async function saveLocalEvents(events: Event[]) {
  await AsyncStorage.setItem(LOCAL_EVENTS_STORAGE_KEY, JSON.stringify(events));
}

export async function prependLocalEvent(event: Event) {
  const eventDedupeKey = getLocalEventDedupeKey(event);
  const currentEvents = (await readLocalEvents()).filter((item) => (
    !isLocalQaArtifactText(item.id, item.title, item.description)
    && item.id !== event.id
    && getLocalEventDedupeKey(item) !== eventDedupeKey
  ));
  const nextEvents = [
    event,
    ...currentEvents,
  ];
  await saveLocalEvents(nextEvents);
  return nextEvents;
}
