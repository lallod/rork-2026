import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Event } from "@/mocks/events";

export type LocalEventAdminState = Record<string, { status: NonNullable<Event["status"]> }>;

const LOCAL_EVENT_ADMIN_STATE_STORAGE_KEY = "kurdlove_local_event_admin_state";
const EVENT_STATUSES = new Set<NonNullable<Event["status"]>>(["published", "hidden", "reported"]);

function isLocalEventAdminState(value: unknown): value is LocalEventAdminState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.entries(value).every(([eventId, item]) => (
    typeof eventId === "string"
    && Boolean(item)
    && typeof item === "object"
    && !Array.isArray(item)
    && EVENT_STATUSES.has((item as Partial<{ status: Event["status"] }>).status as NonNullable<Event["status"]>)
  ));
}

export async function fetchLocalEventAdminState(): Promise<LocalEventAdminState> {
  const rawValue = await AsyncStorage.getItem(LOCAL_EVENT_ADMIN_STATE_STORAGE_KEY);
  if (!rawValue) {
    return {};
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (isLocalEventAdminState(parsed)) {
      return parsed;
    }
  } catch {
    return {};
  }

  return {};
}

export async function saveLocalEventAdminState(state: LocalEventAdminState) {
  await AsyncStorage.setItem(LOCAL_EVENT_ADMIN_STATE_STORAGE_KEY, JSON.stringify(state));
}

export async function updateLocalEventAdminState(eventId: string, status: NonNullable<Event["status"]>) {
  const currentState = await fetchLocalEventAdminState();
  const nextState = {
    ...currentState,
    [eventId]: { status },
  };
  await saveLocalEventAdminState(nextState);
  return nextState;
}
