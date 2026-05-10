import { apiClient } from "@/lib/api/client";
import { Event } from "@/mocks/events";

interface LiveEventsResponse {
  events: Event[];
}

interface LiveEventResponse {
  event?: Event;
  data?: Event;
}

export async function fetchLiveEvents(userId?: string): Promise<Event[]> {
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : "";
  const payload = await apiClient.get<LiveEventsResponse>(`/api/events${query}`);
  if (!Array.isArray(payload.events)) {
    throw new Error("Invalid live events payload");
  }

  return payload.events;
}

export async function fetchLiveAdminEvents(): Promise<Event[]> {
  const payload = await apiClient.get<LiveEventsResponse>("/api/events?includeHidden=true");
  if (!Array.isArray(payload.events)) {
    throw new Error("Invalid live admin events payload");
  }

  return payload.events;
}

export async function fetchLiveEvent(eventId: string, userId?: string): Promise<Event> {
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : "";
  const payload = await apiClient.get<LiveEventResponse>(`/api/events/${encodeURIComponent(eventId)}${query}`);
  const event = payload.event ?? payload.data;
  if (!event?.id) {
    throw new Error("Invalid live event payload");
  }

  return event;
}

export async function rsvpLiveEvent(eventId: string, isRsvp: boolean, userId = "u1"): Promise<Event> {
  const payload = await apiClient.patch<LiveEventResponse>(`/api/events/${encodeURIComponent(eventId)}/rsvp`, { isRsvp, userId });
  const event = payload.event ?? payload.data;
  if (!event?.id) {
    throw new Error("Invalid live event RSVP payload");
  }

  return event;
}
