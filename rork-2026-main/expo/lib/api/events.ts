import { apiClient, withApiQuery } from "@/lib/api/client";
import { PublishedContentReadError } from "./publicationResult";
import { confirmEventRsvp, setSupabaseEventRsvp, type EventRsvpConfirmation } from "./eventRsvps";
import { removeSupabaseEvent } from "./eventRemoval";
import * as Crypto from "expo-crypto";
import { confirmPublication, withPublicationAccount, type PublicationAccount } from "./publicationAccount";
import { isSameLiveUserId } from "@/lib/api/userIds";
import type { Event } from "@/types/domain";
import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import { attachSignedSupabaseMediaUrls, resolvedSupabaseMediaUrl } from "@/lib/supabase/mediaUrls";
import { fetchSupabaseProfileAvatars } from "@/lib/api/profiles";
import {
  fetchSyntheticActivities,
  isSyntheticActivityId,
  syntheticActivityReadOnlyError,
  type SyntheticActivityRecord,
} from "@/lib/api/syntheticActivity";
import { fetchSyntheticActivityEngagement, readSyntheticActivityEngagement, setSyntheticActivityInteraction } from "@/lib/api/syntheticInteractions";
import { formatAppDate, formatAppTime } from "@/lib/i18n";
import { discoveryPageBounds, fetchVisiblePrefix } from "@/lib/api/discoveryPaging";
import { containsTextFilter } from "@/lib/api/searchFilter";

interface LiveEventsResponse {
  events: Event[];
}

interface LiveEventResponse {
  event?: Event;
  data?: Event;
}

interface EventCategoriesResponse {
  data?: LiveEventCategory[];
  categories?: LiveEventCategory[];
}

export interface CreateEventPayload {
  userId: string;
  clientActionId?: string;
  title: string;
  description: string;
  category: string;
  city: string;
  country?: string;
  language?: string;
  coverImageUrl?: string;
  coverMediaAssetId?: string;
  startsAt?: string;
  capacity?: number;
}

export interface LiveEventCategory {
  slug: string;
  label: string;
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

type EventRow = {
  id: string;
  organizer_id: string | null;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at?: string | null;
  city: string | null;
  country: string | null;
  venue_name?: string | null;
  address?: string | null;
  cover_image_url?: string | null;
  cover_media_asset_id?: string | null;
  capacity?: number | null;
  category?: string | null;
  status: string;
  deleted_at?: string | null;
};

const EVENT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function validateEventRows(data: unknown, options: { limit: number; ownerId?: string; eventId?: string; publicOnly?: boolean }): EventRow[] {
  if (!Array.isArray(data) || data.length > options.limit) throw new Error("Invalid live event payload");
  const ids = new Set<string>();
  for (const row of data) {
    if (!row || typeof row !== "object" || Array.isArray(row)
      || typeof row.id !== "string" || !EVENT_UUID.test(row.id) || ids.has(row.id)
      || typeof row.organizer_id !== "string" || !EVENT_UUID.test(row.organizer_id) || row.deleted_at !== null
      || (options.ownerId && row.organizer_id !== options.ownerId) || (options.eventId && row.id !== options.eventId)
      || typeof row.title !== "string" || typeof row.starts_at !== "string" || !Number.isFinite(Date.parse(row.starts_at))
      || !["approved", "pending", "hidden", "rejected", "deleted", "reported"].includes(row.status)
      || (options.publicOnly && row.status !== "approved")) throw new Error("Invalid live event payload");
    ids.add(row.id);
  }
  return data as EventRow[];
}

type OrganizerRow = {
  user_id: string;
  display_name: string | null;
  status?: string | null;
  profile_completed_at?: string | null;
  completion_score?: number | null;
  is_synthetic_user?: boolean | null;
};

type EventMediaAssetRow = {
  id: string;
  bucket: string | null;
  storage_path: string | null;
  external_url?: string | null;
};

type EventRsvpSummaryRow = {
  event_id: string;
  going_count: number | string;
  current_status: string | null;
};

const DEFAULT_EVENT_CATEGORIES = ["Cultural", "Film", "Food", "Music", "Art", "Community"];

type SyntheticEventActivity = SyntheticActivityRecord & {
  title?: string; description?: string; cover?: string; startsAt?: string; location?: string;
  city?: string; country?: string; attendees?: number; maxAttendees?: number; category?: string; price?: string;
};

function mapSyntheticEvent(activity: SyntheticEventActivity): Event {
  const startsAt = activity.startsAt ?? activity.occurredAt;
  return {
    id: activity.id,
    title: `AI test · ${activity.title ?? "Synthetic test event"}`,
    description: activity.description ?? "",
    cover: activity.cover ?? "",
    startsAt,
    date: formatEventDate(startsAt),
    time: formatEventTime(startsAt),
    location: activity.location ?? [activity.city, activity.country].filter(Boolean).join(", "),
    city: activity.city ?? activity.actor.city ?? "",
    country: activity.country ?? activity.actor.country ?? undefined,
    attendees: Number(activity.attendees ?? 0),
    maxAttendees: Number(activity.maxAttendees ?? 0),
    organizerId: activity.actor.id,
    organizer: `${activity.actor.name} · AI test`,
    organizerAvatar: activity.actor.avatar,
    category: activity.category ?? "Community",
    isRsvp: false,
    price: activity.price ?? "Free",
    status: "published",
    isSynthetic: true,
    syntheticDisclosure: activity.syntheticDisclosure,
  };
}

async function mapSyntheticEventsWithMemberEngagement(activities: SyntheticEventActivity[], expectedUserId?: string, account?: PublicationAccount) {
  account?.assertCurrent();
  const seen = new Set<string>();
  if (account) for (const activity of activities) {
    if (typeof activity.id !== "string" || !activity.id.startsWith("ai:") || !EVENT_UUID.test(activity.id.slice(3))
      || seen.has(activity.id) || activity.activityType !== "event" || activity.isSynthetic !== true
      || !activity.actor || typeof activity.actor.id !== "string" || typeof activity.actor.name !== "string"
      || typeof activity.occurredAt !== "string" || !Number.isFinite(Date.parse(activity.startsAt ?? activity.occurredAt))
      || [activity.attendees, activity.maxAttendees].some((value) => value != null && (!Number.isSafeInteger(value) || value < 0))) throw new Error("Invalid live event payload");
    seen.add(activity.id);
  }
  const engagementById = account
    ? await readSyntheticActivityEngagement(activities.map((activity) => activity.id), account.client)
    : await fetchSyntheticActivityEngagement(activities.map((activity) => activity.id), expectedUserId);
  account?.assertCurrent();
  return activities.map((activity) => {
    const event = mapSyntheticEvent(activity);
    const engagement = engagementById.get(activity.id);
    if (!engagement) return event;
    return {
      ...event,
      attendees: event.attendees + engagement.rsvpCount,
      isRsvp: engagement.rsvp,
      saved: engagement.saved,
    };
  });
}

export function getDefaultEventCategoryLabels() {
  return DEFAULT_EVENT_CATEGORIES;
}

function formatEventDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date TBA";
  return formatAppDate(date, { month: "short", day: "numeric", year: "numeric" });
}

function formatEventTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time TBA";
  return formatAppTime(date, { hour: "numeric", minute: "2-digit" });
}

function mapEventStatus(status: string): Event["status"] {
  if (status === "pending") return "pending";
  if (status === "hidden" || status === "rejected" || status === "deleted") return "hidden";
  if (status === "reported") return "reported";
  return "published";
}

async function getCurrentUserId() {
  const { data, error } = await supabase.auth.getUser();
  if (error) return null;
  return data.user?.id ?? null;
}

async function mapEventRows(rows: EventRow[], options: { requireLaunchReadyOrganizer?: boolean; account?: PublicationAccount } = {}): Promise<Event[]> {
  const account = options.account;
  account?.assertCurrent();
  const client = account?.client ?? supabase;
  if (rows.length === 0) return [];

  const eventIds = rows.map((row) => row.id);
  const organizerIds = [...new Set(rows.map((row) => row.organizer_id).filter(Boolean))] as string[];
  const coverMediaAssetIds = [...new Set(rows.map((row) => row.cover_media_asset_id).filter(Boolean))] as string[];
  const [rsvpSummaryResult, organizerResult, coverMediaResult, organizerAvatars] = await Promise.all([
    client.rpc("get_event_rsvp_summaries", { requested_event_ids: eventIds }),
    organizerIds.length
      ? (() => {
          let query = client.from("profiles").select("user_id,display_name,status,profile_completed_at,completion_score,is_synthetic_user").in("user_id", organizerIds).is("deleted_at", null);
          if (options.requireLaunchReadyOrganizer) {
            query = query.eq("status", "active").not("profile_completed_at", "is", null).gte("completion_score", 70).eq("is_synthetic_user", false);
          }
          return query;
        })()
      : Promise.resolve({ data: [] as OrganizerRow[], error: null }),
    coverMediaAssetIds.length
      ? client.from("media_assets").select("id,bucket,storage_path,external_url").in("id", coverMediaAssetIds).is("deleted_at", null)
      : Promise.resolve({ data: [] as EventMediaAssetRow[], error: null }),
    fetchSupabaseProfileAvatars(organizerIds, account),
  ]);
  account?.assertCurrent();
  if (rsvpSummaryResult.error) throw rsvpSummaryResult.error;
  if (organizerResult.error) throw organizerResult.error;
  if (coverMediaResult.error) throw coverMediaResult.error;
  const organizers = organizerResult.data;
  const coverMediaAssets = coverMediaResult.data;

  if (account) {
    const validReferences = (values: unknown, ids: string[], key: string) => {
      if (!Array.isArray(values)) return false;
      const seen = new Set<string>();
      return values.every((value) => {
        if (!value || typeof value !== "object" || Array.isArray(value)
          || !ids.includes(value[key]) || seen.has(value[key])) return false;
        seen.add(value[key]);
        return true;
      });
    };
    if (!validReferences(organizers, organizerIds, "user_id")
      || !validReferences(coverMediaAssets, coverMediaAssetIds, "id")
      || !validReferences(rsvpSummaryResult.data, eventIds, "event_id")
      || rsvpSummaryResult.data.length !== eventIds.length) throw new Error("Invalid live event payload");
    for (const summary of rsvpSummaryResult.data as EventRsvpSummaryRow[]) {
      const count = typeof summary.going_count === "string" && /^(0|[1-9]\d*)$/.test(summary.going_count)
        ? Number(summary.going_count) : summary.going_count;
      if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0
        || (summary.current_status !== null && typeof summary.current_status !== "string")
        || (summary.current_status === "going" && count < 1)) throw new Error("Invalid live event payload");
    }
  }

  const organizerMap = new Map((organizers as OrganizerRow[] | null ?? []).map((profile) => [profile.user_id, profile]));
  const signedCoverMediaAssets = await attachSignedSupabaseMediaUrls((coverMediaAssets as EventMediaAssetRow[] | null ?? []) as EventMediaAssetRow[], account);
  account?.assertCurrent();
  const coverMediaById = new Map(signedCoverMediaAssets.map((media) => [media.id, media]));
  const rsvpSummaries = new Map(((rsvpSummaryResult.data ?? []) as EventRsvpSummaryRow[]).map((summary) => [summary.event_id, summary]));

  const mappedEvents: Array<Event | null> = rows.map((row) => {
    const organizer = row.organizer_id ? organizerMap.get(row.organizer_id) : undefined;
    if (options.requireLaunchReadyOrganizer && row.organizer_id && !organizer) return null;
    const venue = row.venue_name || row.address || [row.city, row.country].filter(Boolean).join(", ") || "Location TBA";
    const coverMedia = row.cover_media_asset_id ? coverMediaById.get(row.cover_media_asset_id) : undefined;
    const coverFromAsset = resolvedSupabaseMediaUrl(coverMedia);
    return {
      id: row.id,
      title: row.title,
      description: row.description ?? "",
      cover: coverFromAsset || row.cover_image_url || "",
      startsAt: row.starts_at,
      date: formatEventDate(row.starts_at),
      time: formatEventTime(row.starts_at),
      location: venue,
      city: row.city ?? "",
      country: row.country ?? undefined,
      attendees: Number(rsvpSummaries.get(row.id)?.going_count ?? 0),
      maxAttendees: row.capacity ?? 0,
      organizerId: row.organizer_id ?? undefined,
      organizer: organizer?.display_name ?? "KurdLove organizer",
      organizerAvatar: row.organizer_id ? organizerAvatars.get(row.organizer_id) ?? "" : "",
      category: row.category ?? "Community",
      isRsvp: rsvpSummaries.get(row.id)?.current_status === "going",
      price: "Free",
      status: mapEventStatus(row.status),
    };
  });
  return mappedEvents.filter((event): event is Event => Boolean(event));
}

async function fetchSupabaseEvents(params: EventQueryParams = {}, account?: PublicationAccount) {
  account?.assertCurrent();
  const { limit, offset } = discoveryPageBounds(params);
  let query = (account?.client ?? supabase)
    .from("events")
    .select("id,organizer_id,title,description,starts_at,ends_at,city,country,venue_name,address,cover_image_url,cover_media_asset_id,capacity,category,status,deleted_at")
    .is("deleted_at", null)
    .order("starts_at", { ascending: true })
    .order("id", { ascending: true });

  if (!params.includeHidden) query = query.eq("status", "approved");
  if (params.city) query = query.ilike("city", `%${params.city}%`);
  if (params.category && params.category !== "all") query = query.eq("category", params.category);
  const search = params.query ?? params.q;
  if (search) query = query.or(containsTextFilter(["title", "description", "city", "category"], search));
  query = query.range(offset, offset + limit - 1);

  const { data, error } = await query;
  account?.assertCurrent();
  if (error) throw error;
  const rows = account ? validateEventRows(data, { limit, publicOnly: !params.includeHidden }) : (data ?? []) as EventRow[];
  return { items: await mapEventRows(rows, { requireLaunchReadyOrganizer: !params.includeHidden, account }), scanned: rows.length };
}

function compareEventStarts(left: Event, right: Event) {
  const leftTime = Date.parse(left.startsAt ?? "");
  const rightTime = Date.parse(right.startsAt ?? "");
  return (Number.isFinite(leftTime) ? leftTime : Infinity) - (Number.isFinite(rightTime) ? rightTime : Infinity)
    || left.id.localeCompare(right.id);
}

export async function fetchLiveEvents(userIdOrParams?: string | EventQueryParams, expectedUserId?: string): Promise<Event[]> {
  const params = typeof userIdOrParams === "string" ? {} : { ...(userIdOrParams ?? {}) };
  if (isSupabaseAuthEnabled()) {
    return withPublicationAccount(typeof userIdOrParams === "string" ? userIdOrParams : expectedUserId ?? "", async (account) => {
      if (params.includeHidden) return (await fetchSupabaseEvents(params, account)).items;
      const { limit, offset } = discoveryPageBounds(params);
      const liveEvents = await fetchVisiblePrefix(offset + limit, (rawOffset, rawLimit) =>
        fetchSupabaseEvents({ ...params, offset: rawOffset, limit: rawLimit }, account));
      account.assertCurrent();
      if (new Set(liveEvents.map((event) => event.id)).size !== liveEvents.length) throw new Error("Invalid live events payload");
      const activities = await fetchSyntheticActivities<SyntheticEventActivity>("event", { limit: 500 }, account);
      account.assertCurrent();
      const search = (params.query ?? params.q ?? "").trim().toLowerCase();
      const syntheticEvents = (await mapSyntheticEventsWithMemberEngagement(activities, account.userId, account)).filter((event) =>
        (!params.city || event.city.toLowerCase().includes(params.city.toLowerCase()))
        && (!params.category || params.category === "all" || event.category === params.category)
        && (!search || [event.title, event.description, event.city, event.category]
          .some((value) => value.toLowerCase().includes(search)))
      );
      return [...liveEvents, ...syntheticEvents]
        .sort(compareEventStarts)
        .slice(offset, offset + limit);
    });
  }

  const payload = await apiClient.get<LiveEventsResponse>(withApiQuery("/api/events", params));
  if (!Array.isArray(payload.events)) {
    throw new Error("Invalid live events payload");
  }

  return payload.events;
}

export async function fetchLiveAdminEvents(): Promise<Event[]> {
  if (isSupabaseAuthEnabled()) {
    return (await fetchSupabaseEvents({ includeHidden: true, limit: 100 })).items;
  }

  const payload = await apiClient.get<LiveEventsResponse>(withApiQuery("/api/events", { includeHidden: true, limit: 100 }));
  if (!Array.isArray(payload.events)) {
    throw new Error("Invalid live admin events payload");
  }

  return payload.events;
}

export async function fetchLiveEventCategories(): Promise<string[]> {
  if (isSupabaseAuthEnabled()) {
    const { data, error } = await supabase
      .from("event_categories")
      .select("slug,label")
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("label", { ascending: true });
    if (error) throw error;
    const labels = ((data ?? []) as LiveEventCategory[])
      .map((category) => category.label?.trim())
      .filter((label): label is string => Boolean(label));
    return labels.length > 0 ? labels : DEFAULT_EVENT_CATEGORIES;
  }

  const payload = await apiClient.get<EventCategoriesResponse>("/api/events/categories");
  const categories = payload.categories ?? payload.data ?? [];
  const labels = categories
    .map((category) => category.label?.trim())
    .filter((label): label is string => Boolean(label));
  return labels.length > 0 ? labels : DEFAULT_EVENT_CATEGORIES;
}

export async function fetchLiveOwnEvents(userId: string): Promise<Event[]> {
  if (isSupabaseAuthEnabled()) {
    return withPublicationAccount(userId, async (account) => {
      account.assertCurrent();
      const { data, error } = await account.client
        .from("events")
        .select("id,organizer_id,title,description,starts_at,ends_at,city,country,venue_name,address,cover_image_url,cover_media_asset_id,capacity,category,status,deleted_at")
        .eq("organizer_id", account.userId)
        .is("deleted_at", null)
        .order("starts_at", { ascending: true })
        .order("id", { ascending: true })
        .limit(100);
      account.assertCurrent();
      if (error) throw error;
      return mapEventRows(validateEventRows(data, { limit: 100, ownerId: account.userId }), { account });
    });
  }

  const events = await fetchLiveEvents({ includeHidden: true, limit: 100 });
  return events.filter((event) => event.organizerId === userId);
}

export async function fetchLiveEvent(eventId: string, userId?: string): Promise<Event> {
  if (isSupabaseAuthEnabled()) {
    if (typeof eventId !== "string" || !EVENT_UUID.test(eventId.startsWith("ai:") ? eventId.slice(3) : eventId)) throw new Error("Invalid live event payload");
    return withPublicationAccount(userId ?? "", async (account) => {
      if (isSyntheticActivityId(eventId)) {
        const activities = await fetchSyntheticActivities<SyntheticEventActivity>("event", { activityId: eventId, limit: 1 }, account);
        account.assertCurrent();
        const [activity] = activities;
        if (activities.length !== 1 || activity?.id !== eventId) throw new Error("AI test event is not available");
        const [event] = await mapSyntheticEventsWithMemberEngagement([activity], account.userId, account);
        return event ?? mapSyntheticEvent(activity);
      }
      const { data, error } = await account.client
        .from("events")
        .select("id,organizer_id,title,description,starts_at,ends_at,city,country,venue_name,address,cover_image_url,cover_media_asset_id,capacity,category,status,deleted_at")
        .eq("id", eventId)
        .is("deleted_at", null)
        .single();
      account.assertCurrent();
      if (error) throw error;
      const [row] = validateEventRows([data], { limit: 1, eventId });
      if (row.status !== "approved" && !isSameLiveUserId(row.organizer_id ?? undefined, account.userId)) {
        throw new Error("Event is not available");
      }
      const [event] = await mapEventRows([row], { requireLaunchReadyOrganizer: row.status === "approved", account });
      if (!event?.id) throw new Error("Invalid live event payload");
      return event;
    });
  }

  const payload = await apiClient.get<LiveEventResponse>(`/api/events/${encodeURIComponent(eventId)}`);
  const event = payload.event ?? payload.data;
  if (!event?.id) {
    throw new Error("Invalid live event payload");
  }

  return event;
}

export async function rsvpLiveEvent(eventId: string, isRsvp: boolean, userId: string): Promise<EventRsvpConfirmation> {
  if (!eventId || typeof eventId !== "string" || typeof isRsvp !== "boolean") throw new Error("Invalid live event RSVP payload");
  if (isSyntheticActivityId(eventId)) {
    return withPublicationAccount(userId, async (account) => {
      await setSyntheticActivityInteraction(eventId, "rsvp", isRsvp, account.userId);
      return confirmEventRsvp(await fetchLiveEvent(eventId, account.userId), eventId, isRsvp);
    });
  }
  if (isSupabaseAuthEnabled()) {
    return setSupabaseEventRsvp(eventId, isRsvp, userId);
  }

  const payload = await apiClient.patch<LiveEventResponse>(`/api/events/${encodeURIComponent(eventId)}/rsvp`, { isRsvp });
  return confirmEventRsvp(payload.event ?? payload.data, eventId, isRsvp);
}

export async function createLiveEvent(payload: CreateEventPayload): Promise<Event> {
  const { userId: _userId, clientActionId: _clientActionId, ...requestPayload } = payload;
  if (isSupabaseAuthEnabled()) {
    return withPublicationAccount(payload.userId, async (account) => {
      const id = payload.clientActionId ?? Crypto.randomUUID();
      const columns = "id,organizer_id,title,description,starts_at,ends_at,city,country,venue_name,address,cover_image_url,cover_media_asset_id,capacity,category,status,deleted_at";
      const data = await confirmPublication<EventRow>({
        id, account,
        insert: () => account.client.from("events").insert({
          id,
          organizer_id: account.userId,
          title: payload.title,
          description: payload.description,
          starts_at: payload.startsAt ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          city: payload.city,
          country: payload.country ?? null,
          category: payload.category,
          language: payload.language ?? null,
          cover_image_url: payload.coverMediaAssetId ? null : payload.coverImageUrl ?? null,
          cover_media_asset_id: payload.coverMediaAssetId ?? null,
          capacity: payload.capacity ?? 50,
          status: "pending",
          visibility: "public",
        }).select(columns).single(),
        findExisting: () => account.client.from("events").select(columns)
          .eq("id", id).eq("organizer_id", account.userId).is("deleted_at", null).maybeSingle(),
      });
      account.assertCurrent();
      if (data.organizer_id !== account.userId) throw new Error("Invalid created event payload");
      try {
        const rows = validateEventRows([data], { limit: 1, ownerId: account.userId, eventId: id });
        const [event] = await mapEventRows(rows, { account });
        account.assertCurrent();
        if (!event?.id) throw new Error("Invalid created event payload");
        return event;
      } catch {
        account.assertCurrent();
        throw new PublishedContentReadError(data.id);
      }
    });
  }

  const response = await apiClient.post<LiveEventResponse>("/api/events", requestPayload);
  const event = response.event ?? response.data;
  if (!event?.id) {
    throw new Error("Invalid created event payload");
  }

  return event;
}

export async function retryLiveEventPublication(payload: CreateEventPayload & { clientActionId: string; startsAt: string }, beforeCreate?: () => Promise<void>): Promise<Event> {
  if (!isSupabaseAuthEnabled() || !EVENT_UUID.test(payload.clientActionId)) throw new Error("Could not confirm publication");
  const found = await withPublicationAccount(payload.userId, async account => {
    const { data, error } = await account.client.from("events")
      .select("id,organizer_id,deleted_at").eq("id", payload.clientActionId).eq("organizer_id", account.userId).maybeSingle();
    account.assertCurrent();
    if (error) throw error;
    if (data === null) return false;
    if (!data || data.id !== payload.clientActionId || data.organizer_id !== account.userId || data.deleted_at !== null) {
      throw new Error("Could not confirm publication");
    }
    return true;
  });
  if (found) return fetchLiveEvent(payload.clientActionId, payload.userId);
  if (!Number.isFinite(Date.parse(payload.startsAt)) || Date.parse(payload.startsAt) <= Date.now()) throw new Error("Event date must be in the future");
  await beforeCreate?.();
  // An explicit retry keeps the durable ID even if another client commits after this read.
  return createLiveEvent(payload);
}

export async function deleteLiveEvent(eventId: string, expectedUserId: string): Promise<void> {
  if (isSyntheticActivityId(eventId)) throw syntheticActivityReadOnlyError();
  if (isSupabaseAuthEnabled()) {
    return removeSupabaseEvent(eventId, expectedUserId);
  }

  await apiClient.delete(`/api/events/${encodeURIComponent(eventId)}`);
}
