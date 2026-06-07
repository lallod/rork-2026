import { apiClient, withApiQuery } from "@/lib/api/client";
import { Event } from "@/mocks/events";

interface LiveEventsResponse {
  events: Event[];
}

interface LiveEventResponse {
  event?: Event;
  data?: Event;
}

export interface CreateEventPayload {
  userId?: string;
  title: string;
  description: string;
  category: string;
  city: string;
  country?: string;
  language?: string;
  coverImageUrl?: string;
  startsAt?: string;
}

export interface EventQueryParams {
  city?: string;
  category?: string;
  query?: string;
  q?: string;
  limit?: number;
  offset?: number;
  includeHidden?: boolean;
}

export async function fetchLiveEvents(userIdOrParams?: string | EventQueryParams): Promise<Event[]> {
  const params = typeof userIdOrParams === "string" ? {} : { ...(userIdOrParams ?? {}) };
  const payload = await apiClient.get<LiveEventsResponse>(withApiQuery("/api/events", params));
  if (!Array.isArray(payload.events)) {
    throw new Error("Invalid live events payload");
  }

  return payload.events;
}

export async function fetchLiveAdminEvents(): Promise<Event[]> {
  const payload = await apiClient.get<LiveEventsResponse>(withApiQuery("/api/events", { includeHidden: true, limit: 100 }));
  if (!Array.isArray(payload.events)) {
    throw new Error("Invalid live admin events payload");
  }

  return payload.events;
}

export async function fetchLiveEvent(eventId: string, userId?: string): Promise<Event> {
  void userId;
  const payload = await apiClient.get<LiveEventResponse>(`/api/events/${encodeURIComponent(eventId)}`);
  const event = payload.event ?? payload.data;
  if (!event?.id) {
    throw new Error("Invalid live event payload");
  }

  return event;
}

export async function rsvpLiveEvent(eventId: string, isRsvp: boolean, userId: string): Promise<Event> {
  void userId;
  const payload = await apiClient.patch<LiveEventResponse>(`/api/events/${encodeURIComponent(eventId)}/rsvp`, { isRsvp });
  const event = payload.event ?? payload.data;
  if (!event?.id) {
    throw new Error("Invalid live event RSVP payload");
  }

  return event;
}

export async function createLiveEvent(payload: CreateEventPayload): Promise<Event> {
  const { userId: _userId, ...requestPayload } = payload;
  const response = await apiClient.post<LiveEventResponse>("/api/events", requestPayload);
  const event = response.event ?? response.data;
  if (!event?.id) {
    throw new Error("Invalid created event payload");
  }

  return event;
}
