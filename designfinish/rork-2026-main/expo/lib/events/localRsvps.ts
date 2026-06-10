import AsyncStorage from "@react-native-async-storage/async-storage";

const LOCAL_EVENT_RSVPS_STORAGE_KEY = "kurdlove_local_event_rsvps";

interface LocalEventRsvp {
  userId: string;
  eventId: string;
  isGoing: boolean;
  updatedAt: string;
}

function isLocalEventRsvp(value: unknown): value is LocalEventRsvp {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<LocalEventRsvp>;
  return typeof item.userId === "string"
    && typeof item.eventId === "string"
    && typeof item.isGoing === "boolean"
    && typeof item.updatedAt === "string";
}

async function readStoredRsvps() {
  const rawValue = await AsyncStorage.getItem(LOCAL_EVENT_RSVPS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isLocalEventRsvp);
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredRsvps(rsvps: LocalEventRsvp[]) {
  await AsyncStorage.setItem(LOCAL_EVENT_RSVPS_STORAGE_KEY, JSON.stringify(rsvps));
}

export async function fetchLocalEventRsvp(userId: string, eventId: string): Promise<boolean | null> {
  const rsvps = await readStoredRsvps();
  return rsvps.find((item) => item.userId === userId && item.eventId === eventId)?.isGoing ?? null;
}

export async function saveLocalEventRsvp(userId: string, eventId: string, isGoing: boolean) {
  const rsvps = await readStoredRsvps();
  const nextRsvp: LocalEventRsvp = {
    userId,
    eventId,
    isGoing,
    updatedAt: new Date().toISOString(),
  };
  const nextRsvps = [
    nextRsvp,
    ...rsvps.filter((item) => item.userId !== userId || item.eventId !== eventId),
  ];
  await saveStoredRsvps(nextRsvps);
  return isGoing;
}
