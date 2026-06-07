import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { ArrowLeft, BadgeCheck, Bookmark, Calendar, Check, Clock, Flag, MapPin, MessageCircle, Share2, Ticket, Users } from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { mockEvents, type Event } from "@/mocks/events";
import AppBottomNav from "@/components/AppBottomNav";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { fetchLiveEvent, rsvpLiveEvent } from "@/lib/api/events";
import { getApiBaseUrl } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { useAppData } from "@/contexts/AppDataContext";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { firstParam } from "@/lib/routing/params";
import { fetchLiveSavedItems, toggleLiveSavedItem } from "@/lib/api/social";
import { openChat } from "@/lib/routing/chat";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { fetchLocalEvent, fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalSavedItems, toggleLocalSavedItem } from "@/lib/social/localSaved";
import { fetchLocalEventRsvp, saveLocalEventRsvp } from "@/lib/events/localRsvps";
import { fetchLocalEventAdminState } from "@/lib/events/localEventAdminState";
import { applyLocalEventAdminState, isPublicEventStatus } from "@/lib/events/publicEventVisibility";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";

function formatSpotCount(count: number) {
  return `${count} ${count === 1 ? "spot" : "spots"} left`;
}

function isNotFoundError(error: unknown) {
  return error instanceof Error && /not found|removed/i.test(error.message);
}

function isLocalEventId(value?: string) {
  return Boolean(value?.startsWith("local-event-"));
}

function getEventLookupIds(eventId?: string) {
  if (!eventId) return [];
  const prefixedId = eventId.match(/^\d+$/) ? `e${eventId}` : null;
  return Array.from(new Set([eventId, prefixedId].filter(Boolean))) as string[];
}

function getEventIdFromLocation() {
  const location = (globalThis as { location?: { href?: string } }).location;
  if (!location?.href) return undefined;

  try {
    const params = new URL(location.href).searchParams;
    return params.get("eventId") ?? params.get("id") ?? undefined;
  } catch {
    return undefined;
  }
}

export default function EventDetailScreen() {
  const params = useLocalSearchParams<{ eventId?: string | string[]; id?: string | string[] }>();
  const eventId = firstParam(params.eventId) ?? firstParam(params.id) ?? getEventIdFromLocation();
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const usingLiveEvents = dataSourceMode === "live";
  const liveCurrentUserId = usingLiveEvents && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const eventLookupIds = useMemo(() => getEventLookupIds(eventId), [eventId]);
  const preferencesQuery = useQuery<LiveUserPreference>({
    queryKey: queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode),
    queryFn: () => usingLiveEvents ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: !usingLiveEvents || (!isCurrentUserLoading && Boolean(liveCurrentUserId)),
    staleTime: 10_000,
  });
  const excludedShareProfileIds = useMemo(
    () => [...(preferencesQuery.data?.hiddenProfileIds ?? []), ...(preferencesQuery.data?.blockedProfileIds ?? [])],
    [preferencesQuery.data?.blockedProfileIds, preferencesQuery.data?.hiddenProfileIds]
  );
  const shareTarget = useMemo(
    () => getFirstShareTarget(currentUser, profiles, excludedShareProfileIds),
    [currentUser, excludedShareProfileIds, profiles]
  );
  const localDraftEventsQuery = useQuery<Event[]>({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    enabled: !usingLiveEvents,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localEventAdminStateQuery = useQuery({
    queryKey: queryKeys.events.localAdminState,
    queryFn: fetchLocalEventAdminState,
    enabled: !usingLiveEvents && Boolean(eventId),
    refetchOnMount: "always",
    staleTime: 0,
  });
  const localEventDetailQuery = useQuery<Event | null>({
    queryKey: queryKeys.events.localDetail(eventId ?? "unknown"),
    queryFn: async () => (await fetchLocalEvent(eventId ?? "")) ?? null,
    enabled: !usingLiveEvents && Boolean(eventId),
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const fallbackEvent = useMemo(() => {
    if (!eventId) return undefined;
    return (localDraftEventsQuery.data ?? []).find((item) => eventLookupIds.includes(item.id))
      ?? mockEvents.find((item) => eventLookupIds.includes(item.id));
  }, [eventId, eventLookupIds, localDraftEventsQuery.data]);
  const localEvent = useMemo(() => {
    if (usingLiveEvents) return undefined;
    const eventWithFallback = localEventDetailQuery.data ?? fallbackEvent;
    if (!eventWithFallback) return undefined;
    return applyLocalEventAdminState([eventWithFallback], localEventAdminStateQuery.data)[0];
  }, [fallbackEvent, localEventAdminStateQuery.data, localEventDetailQuery.data, usingLiveEvents]);
  const publicLocalEvent = localEvent && isPublicEventStatus(localEvent.status) ? localEvent : undefined;
  const shouldFetchLiveEventDetail = Boolean(eventId && hasApiBaseUrl && !isLocalEventId(eventId) && (usingLiveEvents || !publicLocalEvent));
  const liveEventQuery = useQuery({
    queryKey: queryKeys.events.detail(eventId ?? "unknown"),
    queryFn: () => fetchLiveEvent(eventId ?? "", liveCurrentUserId),
    enabled: (usingLiveEvents || shouldFetchLiveEventDetail) && !isCurrentUserLoading && Boolean(liveCurrentUserId) && Boolean(eventId),
    staleTime: 30_000,
    retry: false,
  });
  const liveEvent = liveEventQuery.data;
  const event = usingLiveEvents ? liveEvent ?? fallbackEvent : liveEvent ?? publicLocalEvent;
  const eventUsesLiveApi = Boolean(liveEvent?.id === event?.id);
  const shouldUseLiveSavedItems = usingLiveEvents && eventUsesLiveApi;
  const [localRsvp, setLocalRsvp] = useState<boolean | null>(null);
  const [rsvpNotice, setRsvpNotice] = useState<string | null>(null);
  const [isRsvpSaving, setIsRsvpSaving] = useState(false);
  const [localSaved, setLocalSaved] = useState<boolean | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [isSavedSaving, setIsSavedSaving] = useState(false);
  const activeEventId = event?.id ?? eventId ?? "";
  useEffect(() => {
    setLocalRsvp(null);
    setRsvpNotice(null);
    setLocalSaved(null);
    setSavedNotice(null);
  }, [activeEventId]);
  const localRsvpQuery = useQuery({
    queryKey: queryKeys.events.localRsvp(liveCurrentUserId, event?.id ?? "unknown"),
    queryFn: () => fetchLocalEventRsvp(liveCurrentUserId, event?.id ?? ""),
    enabled: !eventUsesLiveApi && Boolean(event?.id),
    refetchOnMount: "always",
  });
  const isGoing = localRsvp ?? localRsvpQuery.data ?? event?.isRsvp ?? false;
  const attendeeCount = event ? Math.max(0, event.attendees + (isGoing && !event.isRsvp ? 1 : 0) - (!isGoing && event.isRsvp ? 1 : 0)) : 0;
  const savedItemsQuery = useQuery({
    queryKey: shouldUseLiveSavedItems ? queryKeys.saved.live(liveCurrentUserId) : queryKeys.saved.local(liveCurrentUserId),
    queryFn: () => shouldUseLiveSavedItems ? fetchLiveSavedItems(liveCurrentUserId) : fetchLocalSavedItems(liveCurrentUserId),
    enabled: eventUsesLiveApi ? !isCurrentUserLoading && Boolean(liveCurrentUserId) && Boolean(event?.id) : Boolean(event?.id),
    staleTime: 10_000,
    refetchOnMount: "always",
    retry: 1,
  });
  const isSaved = localSaved ?? Boolean(event?.id && savedItemsQuery.data?.some((item) => item.entityType === "event" && item.entityId === event.id));
  const organizerUserId = event?.organizerId ?? "";
  const isOwnOrganizer = Boolean(event?.organizerId && isSameLiveUserId(event.organizerId, liveCurrentUserId));
  const canMessageOrganizer = Boolean(organizerUserId) && !isOwnOrganizer;
  const canRsvp = !isOwnOrganizer;
  const isEventActionBusy = isRsvpSaving || isSavedSaving;
  const eventNotFound = isNotFoundError(liveEventQuery.error);
  const isLocalEventVisibilityLoading = !usingLiveEvents && Boolean(eventId) && localEventAdminStateQuery.isLoading;

  const handleRsvp = async () => {
    if (isRsvpSaving) return;
    if (!event || !canRsvp) return;
    setIsRsvpSaving(true);
    const nextIsGoing = !isGoing;
    setLocalRsvp(nextIsGoing);
    setRsvpNotice(nextIsGoing ? "RSVP saved" : "RSVP removed");
    setSavedNotice(null);

    if (shouldUseLiveSavedItems) {
      try {
        const syncedEvent = await rsvpLiveEvent(event.id, nextIsGoing, liveCurrentUserId);
        setLocalRsvp(syncedEvent.isRsvp);
        queryClient.setQueryData(queryKeys.events.detail(event.id), syncedEvent);
        void queryClient.invalidateQueries({ queryKey: queryKeys.events.live });
      } catch {
        setLocalRsvp(isGoing);
        setRsvpNotice("Could not save RSVP. Try again.");
      } finally {
        setIsRsvpSaving(false);
      }
      return;
    }

    try {
      const syncedGoing = await saveLocalEventRsvp(liveCurrentUserId, event.id, nextIsGoing);
      setLocalRsvp(syncedGoing);
      queryClient.setQueryData(queryKeys.events.localRsvp(liveCurrentUserId, event.id), syncedGoing);
    } catch {
      setLocalRsvp(isGoing);
      setRsvpNotice("Could not save RSVP. Try again.");
    } finally {
      setIsRsvpSaving(false);
    }
  };

  const toggleSaved = async () => {
    if (isSavedSaving) return;
    if (!event) return;
    setIsSavedSaving(true);
    const previousSaved = isSaved;
    const nextSaved = !previousSaved;
    setLocalSaved(nextSaved);
    setSavedNotice(nextSaved ? "Event saved" : "Event removed from saved");
    setRsvpNotice(null);
    if (shouldUseLiveSavedItems) {
      try {
        const syncedSaved = await toggleLiveSavedItem("event", event.id, liveCurrentUserId);
        setLocalSaved(syncedSaved);
        setSavedNotice(syncedSaved ? "Event saved" : "Event removed from saved");
        void queryClient.invalidateQueries({ queryKey: queryKeys.saved.live(liveCurrentUserId) });
      } catch {
        setLocalSaved(previousSaved);
        setSavedNotice("Could not update saved event");
      } finally {
        setIsSavedSaving(false);
      }
      return;
    }

    try {
      const result = await toggleLocalSavedItem({
        entityType: "event",
        entityId: event.id,
        userId: liveCurrentUserId,
        entityTitle: event.title,
        entityMeta: `${event.city} - ${event.date}`,
        route: "/event-detail",
      });
      setLocalSaved(result.saved);
      setSavedNotice(result.saved ? "Event saved" : "Event removed from saved");
      queryClient.setQueryData(queryKeys.saved.local(liveCurrentUserId), result.items);
    } catch {
      setLocalSaved(previousSaved);
      setSavedNotice("Could not update saved event");
    } finally {
      setIsSavedSaving(false);
    }
  };

  if (usingLiveEvents && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  if (!event) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.missingState}>
          <Calendar size={38} color={colors.mutedForeground} />
          <Text style={[styles.missingTitle, { color: colors.foreground }]}>
            {liveEventQuery.isLoading || isLocalEventVisibilityLoading ? "Loading event..." : eventNotFound ? "Event not found" : "Could not load event"}
          </Text>
          <Text style={[styles.missingText, { color: colors.mutedForeground }]}>
            {liveEventQuery.isLoading || isLocalEventVisibilityLoading ? "Checking the latest event details." : eventNotFound ? "This event may have been removed or is not available." : liveEventQuery.isError ? "Connection unavailable. Go back and try again." : "This event may have been removed or is not available."}
          </Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to events" style={[styles.missingButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/events")}>
            <Text style={[styles.missingButtonText, { color: colors.primaryButtonText }]}>Go Back</Text>
          </TouchableOpacity>
        </View>
        <AppBottomNav active="feed" />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Image source={{ uri: event.cover }} style={[styles.cover, { backgroundColor: colors.secondary }]} contentFit="cover" />
          <LinearGradient colors={["rgba(0,0,0,0.08)", "rgba(0,0,0,0.72)"]} style={styles.heroOverlay} />
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to events" style={styles.backButton} activeOpacity={0.75} onPress={() => goBackOrReplace("/events")}>
            <ArrowLeft size={21} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.heroContent}>
            <View style={styles.priceBadge}>
              <Ticket size={13} color="#FFFFFF" />
              <Text style={styles.priceText}>{event.price}</Text>
            </View>
            <Text style={styles.title}>{event.title}</Text>
            <View style={styles.metaRow}>
              <Calendar size={14} color="#FFFFFF" />
              <Text style={styles.metaText}>{event.date}</Text>
              <View style={styles.metaDot} />
              <Clock size={14} color="#FFFFFF" />
              <Text style={styles.metaText}>{event.time}</Text>
            </View>
          </View>
        </View>

        <View style={styles.body}>
          <View style={styles.actionRow}>
            <TouchableOpacity testID="event-share" accessibilityRole="button" accessibilityLabel="Share event with match" accessibilityState={{ disabled: !shareTarget || isEventActionBusy, busy: isEventActionBusy }} aria-disabled={!shareTarget || isEventActionBusy} style={[styles.secondaryAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, (!shareTarget || isEventActionBusy) && styles.disabledAction]} activeOpacity={!shareTarget || isEventActionBusy ? 1 : 0.75} disabled={!shareTarget || isEventActionBusy} onPress={() => {
              if (!shareTarget || isEventActionBusy) return;
              openChat({
                userId: shareTarget.id,
                userName: shareTarget.name,
                sharedEventId: event.id,
                sharedEventName: event.title,
                sharedEventImage: event.cover,
                draftMessage: `Want to go to ${event.title} together?`,
              });
            }}>
              <Share2 size={17} color={colors.primary} />
              <Text style={[styles.secondaryActionText, { color: colors.primary }]}>Share</Text>
            </TouchableOpacity>
            {!isOwnOrganizer ? (
              <>
                <TouchableOpacity testID="event-save" accessibilityRole="button" accessibilityLabel={isSaved ? "Remove saved event" : "Save event"} accessibilityState={{ disabled: isSavedSaving, busy: isSavedSaving }} aria-disabled={isSavedSaving} style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, isSavedSaving && styles.disabledAction]} activeOpacity={isSavedSaving ? 1 : 0.75} onPress={toggleSaved} disabled={isSavedSaving}>
                  <Bookmark size={18} color={isSaved ? colors.gold : colors.primary} fill={isSaved ? colors.gold : "transparent"} />
                </TouchableOpacity>
                <TouchableOpacity testID="event-report" accessibilityRole="button" accessibilityLabel="Report event" accessibilityState={{ disabled: isEventActionBusy, busy: isEventActionBusy }} aria-disabled={isEventActionBusy} disabled={isEventActionBusy} style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, isEventActionBusy && styles.disabledAction]} activeOpacity={isEventActionBusy ? 1 : 0.75} onPress={() => router.push({ pathname: "/report", params: { targetType: "event", targetId: event.id } })}>
                  <Flag size={18} color={colors.destructive} />
                </TouchableOpacity>
              </>
            ) : null}
            <TouchableOpacity testID="event-rsvp" accessibilityRole="button" accessibilityLabel={canRsvp ? (isGoing ? "Remove event RSVP" : "RSVP to event") : "You are the event organizer"} accessibilityState={{ disabled: !canRsvp || isRsvpSaving, busy: isRsvpSaving }} aria-disabled={!canRsvp || isRsvpSaving} style={[styles.primaryAction, { backgroundColor: canRsvp ? (isGoing ? colors.success : colors.primary) : colors.border }, (!canRsvp || isRsvpSaving) && styles.disabledAction]} activeOpacity={!canRsvp || isRsvpSaving ? 1 : 0.78} disabled={!canRsvp || isRsvpSaving} onPress={handleRsvp}>
              {isGoing && canRsvp ? <Check size={17} color="#FFFFFF" /> : null}
              <Text style={styles.primaryActionText}>{isRsvpSaving ? "Saving..." : canRsvp ? (isGoing ? "Going" : "RSVP") : "Organizer"}</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.infoRow}>
              <MapPin size={18} color={colors.primary} />
              <View style={styles.infoTextWrap}>
                <Text style={[styles.infoTitle, { color: colors.foreground }]}>{event.location}</Text>
                <Text style={[styles.infoSubtitle, { color: colors.mutedForeground }]}>{event.city}</Text>
              </View>
            </View>
            <View style={styles.infoRow}>
              <Users size={18} color={colors.primary} />
              <View style={styles.infoTextWrap}>
                <Text style={[styles.infoTitle, { color: colors.foreground }]}>{attendeeCount}/{event.maxAttendees} attending</Text>
                <Text style={[styles.infoSubtitle, { color: colors.mutedForeground }]}>{formatSpotCount(Math.max(event.maxAttendees - attendeeCount, 0))}</Text>
              </View>
            </View>
          </View>

          <View style={[styles.organizerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Image source={{ uri: event.organizerAvatar }} style={[styles.organizerAvatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
            <View style={styles.organizerInfo}>
              <View style={styles.organizerNameRow}>
                <Text style={[styles.organizerName, { color: colors.foreground }]}>{event.organizer}</Text>
                <BadgeCheck size={14} color={colors.info} />
              </View>
              <Text style={[styles.organizerRole, { color: colors.mutedForeground }]}>Organizer</Text>
            </View>
            <TouchableOpacity testID="event-message-organizer" accessibilityRole="button" accessibilityLabel={isOwnOrganizer ? "This is your event listing" : "Message event organizer"} accessibilityState={{ disabled: !canMessageOrganizer || isEventActionBusy, busy: isEventActionBusy }} aria-disabled={!canMessageOrganizer || isEventActionBusy} style={[styles.messageButton, { backgroundColor: colors.secondary }, (!canMessageOrganizer || isEventActionBusy) && styles.disabledAction]} activeOpacity={!canMessageOrganizer || isEventActionBusy ? 1 : 0.75} disabled={!canMessageOrganizer || isEventActionBusy} onPress={() => {
              if (!canMessageOrganizer || isEventActionBusy) return;
              openChat({
                userId: organizerUserId,
                userName: event.organizer,
                sharedEventId: event.id,
                sharedEventName: event.title,
                sharedEventImage: event.cover,
                draftMessage: `Hi ${event.organizer}, I want to ask about ${event.title}.`,
              });
            }}>
              <MessageCircle size={17} color={colors.primary} />
            </TouchableOpacity>
          </View>

          {rsvpNotice || savedNotice ? (
            <View style={[styles.noticeCard, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
              <Text style={[styles.noticeText, { color: colors.textSecondary }]}>{rsvpNotice ?? savedNotice}</Text>
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>About this event</Text>
            <Text style={[styles.description, { color: colors.textSecondary }]}>{event.description}</Text>
          </View>
        </View>
      </ScrollView>
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingBottom: 132 },
  missingState: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 12 },
  missingTitle: { fontSize: 20, fontWeight: "900" as const, textAlign: "center" as const },
  missingText: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  missingButton: { borderRadius: 22, paddingHorizontal: 22, paddingVertical: 12, marginTop: 4 },
  missingButtonText: { fontSize: 14, fontWeight: "900" as const },
  hero: { height: 330, position: "relative" },
  cover: { ...StyleSheet.absoluteFillObject },
  heroOverlay: { ...StyleSheet.absoluteFillObject },
  backButton: { position: "absolute", top: 16, left: 16, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.34)", alignItems: "center", justifyContent: "center" },
  heroContent: { position: "absolute", left: 18, right: 18, bottom: 20, gap: 10 },
  priceBadge: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.2)", paddingHorizontal: 10, paddingVertical: 6 },
  priceText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" as const },
  title: { color: "#FFFFFF", fontSize: 28, lineHeight: 33, fontWeight: "900" as const },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  metaText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" as const },
  metaDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.75)" },
  body: { padding: 16, paddingBottom: 92, gap: 16 },
  infoCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 14, gap: 13 },
  infoRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  infoTextWrap: { flex: 1 },
  infoTitle: { fontSize: 14, fontWeight: "900" as const },
  infoSubtitle: { fontSize: 12, fontWeight: "700" as const, marginTop: 2 },
  organizerCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 12, flexDirection: "row", alignItems: "center", gap: 11 },
  organizerAvatar: { width: 48, height: 48, borderRadius: 18 },
  organizerInfo: { flex: 1 },
  organizerNameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  organizerName: { fontSize: 15, fontWeight: "900" as const },
  organizerRole: { fontSize: 12, fontWeight: "700" as const, marginTop: 2 },
  messageButton: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  section: { gap: 7 },
  sectionTitle: { fontSize: 18, fontWeight: "900" as const },
  description: { fontSize: 14, lineHeight: 22 },
  noticeCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "800" as const },
  actionRow: { flexDirection: "row", gap: 10, marginBottom: 8 },
  secondaryAction: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 19, paddingVertical: 13, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  disabledAction: { opacity: 0.5 },
  secondaryActionText: { fontSize: 14, fontWeight: "900" as const },
  iconAction: { width: 46, borderWidth: StyleSheet.hairlineWidth, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  primaryAction: { flex: 1.4, borderRadius: 19, paddingVertical: 13, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  primaryActionText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" as const },
});
