import type { Event } from "@/types/domain";
import type { LocalEventVisibilityState } from "@/lib/events/localEventVisibilityState";

export function isPublicEventStatus(status?: Event["status"]) {
  return status === undefined || status === "published";
}

export function applyLocalEventVisibilityState(events: Event[], visibilityState?: LocalEventVisibilityState) {
  if (!visibilityState) {
    return events;
  }

  return events.map((event) => {
    const localStatus = Object.hasOwn(visibilityState, event.id) ? visibilityState[event.id]?.status : undefined;
    return localStatus ? { ...event, status: localStatus } : event;
  });
}

export function getPublicEvents(events: Event[], visibilityState?: LocalEventVisibilityState) {
  return applyLocalEventVisibilityState(events, visibilityState).filter((event) => isPublicEventStatus(event.status));
}
