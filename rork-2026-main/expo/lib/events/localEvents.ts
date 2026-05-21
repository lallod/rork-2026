import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Event } from "@/mocks/events";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_EVENTS_STORAGE_KEY = "kurdlove_local_events";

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

export async function fetchLocalEvents(): Promise<Event[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_EVENTS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isLocalEvent)) {
      return parsed.filter((event) => !isLocalQaArtifactText(event.id, event.title, event.description));
    }
  } catch {
    return [];
  }

  return [];
}

export async function saveLocalEvents(events: Event[]) {
  await AsyncStorage.setItem(LOCAL_EVENTS_STORAGE_KEY, JSON.stringify(events));
}

export async function prependLocalEvent(event: Event) {
  const currentEvents = await fetchLocalEvents();
  const nextEvents = [
    event,
    ...currentEvents.filter((item) => item.id !== event.id),
  ];
  await saveLocalEvents(nextEvents);
  return nextEvents;
}
