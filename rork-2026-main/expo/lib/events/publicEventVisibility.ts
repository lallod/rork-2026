import type { Event } from "@/mocks/events";
import type { LocalEventAdminState } from "@/lib/events/localEventAdminState";

export function isPublicEventStatus(status?: Event["status"]) {
  return !status || status === "published";
}

export function applyLocalEventAdminState(events: Event[], adminState?: LocalEventAdminState) {
  if (!adminState) {
    return events;
  }

  return events.map((event) => {
    const localStatus = adminState[event.id]?.status;
    return localStatus ? { ...event, status: localStatus } : event;
  });
}

export function getPublicEvents(events: Event[], adminState?: LocalEventAdminState) {
  return applyLocalEventAdminState(events, adminState).filter((event) => isPublicEventStatus(event.status));
}
