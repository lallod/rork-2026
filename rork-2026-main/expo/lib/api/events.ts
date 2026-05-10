import { apiClient } from "@/lib/api/client";
import { Event } from "@/mocks/events";

interface LiveEventsResponse {
  events: Event[];
}

interface LiveEventResponse {
  event: Event;
}

export async function fetchLiveEvents(): Promise<Event[]> {
  const payload = await apiClient.get<LiveEventsResponse>("/api/events");
  if (!Array.isArray(payload.events)) {
    throw new Error("Invalid live events payload");
  }

  return payload.events;
}

export async function fetchLiveEvent(eventId: string): Promise<Event> {
  const payload = await apiClient.get<LiveEventResponse>(`/api/events/${encodeURIComponent(eventId)}`);
  if (!payload.event?.id) {
    throw new Error("Invalid live event payload");
  }

  return payload.event;
}

export async function rsvpLiveEvent(eventId: string, isRsvp: boolean, userId = "u1"): Promise<Event> {
  const payload = await apiClient.patch<LiveEventResponse>(`/api/events/${encodeURIComponent(eventId)}/rsvp`, { isRsvp, userId });
  if (!payload.event?.id) {
    throw new Error("Invalid live event RSVP payload");
  }

  return payload.event;
}
