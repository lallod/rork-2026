import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { BadgeCheck, Bookmark, Calendar, Check, ClipboardCheck, Clock, Flag, MapPin, MessageCircle, Send, Share2, Ticket, Trash2, UserPlus, Users } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import type { Event } from "@/types/domain";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import Avatar from "@/components/Avatar";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { fetchLiveEvent } from "@/lib/api/events";
import { getApiBaseUrl } from "@/lib/api/client";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { useAppData } from "@/contexts/AppDataContext";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { firstParam } from "@/lib/routing/params";
import { fetchLiveMatches, fetchLiveSavedItems, startLiveConversationOrCreateMessageRequest, toggleLiveSavedItem } from "@/lib/api/social";
import { openChat } from "@/lib/routing/chat";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { fetchLocalEvent, fetchLocalEvents } from "@/lib/events/localEvents";
import LocalEventFeedback from "@/components/LocalEventFeedback";
import { useLocalSavedItem } from "@/lib/social/useLocalSavedItem";
import LocalSavedFeedback from "@/components/LocalSavedFeedback";
import { useLocalEventRsvps } from "@/lib/events/useLocalEventRsvps";
import { useEventRemoval } from "@/lib/events/useEventRemoval";
import { useLiveEventRsvps } from "@/lib/events/useLiveEventRsvps";
import LocalRsvpFeedback from "@/components/LocalRsvpFeedback";
import { fetchLocalEventVisibilityState } from "@/lib/events/localEventVisibilityState";
import { applyLocalEventVisibilityState, isPublicEventStatus } from "@/lib/events/publicEventVisibility";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";
import { useMessageAction } from "@/lib/messages/useMessageAction";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { EventTranslationField } from "@/components/translation/SyntheticEventTranslation";

function formatSpotCount(count: number) {
  return `${count} ${count === 1 ? "spot" : "spots"} left`;
}

function isNotFoundError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return code === "PGRST116" || (typeof message === "string" && /not found|removed|not available/i.test(message));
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
  const { topInset } = useMobileLayout();
  const params = useLocalSearchParams<{ eventId?: string | string[]; id?: string | string[] }>();
  const eventId = firstParam(params.eventId) ?? firstParam(params.id) ?? getEventIdFromLocation();
  const { colors } = useTheme();
  const { dataSourceMode, authUserId } = useAppAccess();
  const translationAccount = useSettingsAccount(authUserId ?? "", JSON.stringify([dataSourceMode, eventId]));
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const usingLiveEvents = dataSourceMode === "live";
  const liveCurrentUserId = usingLiveEvents && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const hasLiveEventBackend = hasApiBaseUrl || isSupabaseAuthEnabled();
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
  const liveShareMatchesQuery = useQuery({
    queryKey: queryKeys.messages.matches(liveCurrentUserId),
    queryFn: () => fetchLiveMatches(liveCurrentUserId),
    enabled: usingLiveEvents && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const shareTarget = useMemo(
    () => getFirstShareTarget(
      currentUser,
      profiles,
      excludedShareProfileIds,
      usingLiveEvents ? (liveShareMatchesQuery.data ?? []).map((match) => match.id) : undefined,
    ),
    [currentUser, excludedShareProfileIds, liveShareMatchesQuery.data, profiles, usingLiveEvents]
  );
  const localDraftEventsQuery = useQuery<Event[]>({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    enabled: !usingLiveEvents,
    retry: false,
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localEventVisibilityStateQuery = useQuery({
    queryKey: queryKeys.events.localVisibilityState,
    queryFn: fetchLocalEventVisibilityState,
    enabled: !usingLiveEvents && Boolean(eventId),
    refetchOnMount: "always",
    staleTime: 0,
  });
  const localEventDetailQuery = useQuery<Event | null>({
    queryKey: queryKeys.events.localDetail(eventId ?? "unknown"),
    queryFn: async () => (await fetchLocalEvent(eventId ?? "")) ?? null,
    retry: false,
    enabled: !usingLiveEvents && Boolean(eventId),
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localEventReadError = !usingLiveEvents && (localDraftEventsQuery.isError || localEventDetailQuery.isError || localEventVisibilityStateQuery.isError);
  const localEventReadLoading = !usingLiveEvents && Boolean(eventId) && (localDraftEventsQuery.isLoading || localEventDetailQuery.isLoading || localEventVisibilityStateQuery.isLoading);
  const fallbackEvent = useMemo(() => {
    if (!eventId) return undefined;
    return (localDraftEventsQuery.data ?? []).find((item) => eventLookupIds.includes(item.id));
  }, [eventId, eventLookupIds, localDraftEventsQuery.data]);
  const localEvent = useMemo(() => {
    if (usingLiveEvents || localEventReadError || localEventReadLoading) return undefined;
    const eventWithFallback = localEventDetailQuery.data ?? fallbackEvent;
    if (!eventWithFallback) return undefined;
    return applyLocalEventVisibilityState([eventWithFallback], localEventVisibilityStateQuery.data)[0];
  }, [fallbackEvent, localEventVisibilityStateQuery.data, localEventDetailQuery.data, usingLiveEvents, localEventReadError, localEventReadLoading]);
  const publicLocalEvent = localEvent && isPublicEventStatus(localEvent.status) ? localEvent : undefined;
  const shouldFetchLiveEventDetail = Boolean(eventId && hasLiveEventBackend && !isLocalEventId(eventId) && (usingLiveEvents || (!localEventReadError && !localEventReadLoading && !publicLocalEvent)));
  const liveEventQuery = useQuery({
    queryKey: queryKeys.events.detail(eventId ?? "unknown", liveCurrentUserId),
    queryFn: () => fetchLiveEvent(eventId ?? "", liveCurrentUserId),
    enabled: (usingLiveEvents || shouldFetchLiveEventDetail) && !isCurrentUserLoading && Boolean(liveCurrentUserId) && Boolean(eventId),
    staleTime: 30_000,
    refetchOnMount: "always",
    retry: false,
  });
  // A failed refresh retains cached data; it is not fresh permission to show the event.
  const liveEvent = liveEventQuery.isSuccess && liveEventQuery.fetchStatus === "idle" && liveEventQuery.isFetchedAfterMount
    ? liveEventQuery.data : undefined;
  const liveEventReadLoading = liveEventQuery.isLoading || liveEventQuery.isFetching;
  const sourceEvent = usingLiveEvents ? liveEvent : localEventReadError || localEventReadLoading ? undefined : liveEvent ?? publicLocalEvent;
  const liveRsvpState = useLiveEventRsvps(liveCurrentUserId, usingLiveEvents && Boolean(liveEvent) && !isCurrentUserLoading, JSON.stringify([authUserId, dataSourceMode, eventId]));
  const event = sourceEvent ? liveRsvpState.apply(sourceEvent) : undefined;
  const eventUsesLiveApi = Boolean(liveEvent?.id === event?.id);
  const isSyntheticEvent = event?.isSynthetic === true;
  const shouldUseLiveSavedItems = usingLiveEvents && eventUsesLiveApi;
  const [rsvpNoticeState, setRsvpNoticeState] = useState<{ scope: string; message: string } | null>(null);
  const [localSaved, setLocalSaved] = useState<boolean | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [isSavedSaving, setIsSavedSaving] = useState(false);
  const { begin: beginMessageAction, busy: isOrganizerMessageSaving } = useMessageAction(
    usingLiveEvents ? authUserId ?? "" : liveCurrentUserId, JSON.stringify([dataSourceMode, liveCurrentUserId, eventId]),
  );
  const activeEventId = event?.id ?? eventId ?? "";
  const rsvpNoticeScope = JSON.stringify([liveCurrentUserId, authUserId, dataSourceMode, activeEventId]);
  const rsvpNotice = rsvpNoticeState?.scope === rsvpNoticeScope ? rsvpNoticeState.message : null;
  const setRsvpNotice = useCallback((message: string | null) => {
    setRsvpNoticeState(message === null ? null : { scope: rsvpNoticeScope, message });
  }, [rsvpNoticeScope]);
  useEffect(() => {
    setRsvpNotice(null);
    setLocalSaved(null);
    setSavedNotice(null);
  }, [activeEventId, setRsvpNotice]);
  const localRsvpState = useLocalEventRsvps(dataSourceMode === "live" && isSupabaseAuthEnabled() ? authUserId ?? "" : liveCurrentUserId, !shouldUseLiveSavedItems && Boolean(event?.id), activeEventId);
  const storedGoing = localRsvpState.values?.[activeEventId];
  const isGoing = shouldUseLiveSavedItems ? event?.isRsvp ?? false : typeof storedGoing === "boolean" ? storedGoing : event?.isRsvp ?? false;
  const attendeeCount = event ? Math.max(0, event.attendees + (isGoing && !event.isRsvp ? 1 : 0) - (!isGoing && event.isRsvp ? 1 : 0)) : 0;
  const localBookmark = useLocalSavedItem(dataSourceMode === "live" && isSupabaseAuthEnabled() ? authUserId ?? "" : liveCurrentUserId, "event", event?.id ?? "", !shouldUseLiveSavedItems);
  const saveDisabled = shouldUseLiveSavedItems ? isSavedSaving : localBookmark.blocked;
  const savedItemsQuery = useQuery({
    queryKey: queryKeys.saved.live(liveCurrentUserId),
    queryFn: () => fetchLiveSavedItems(liveCurrentUserId),
    enabled: shouldUseLiveSavedItems && !isCurrentUserLoading && Boolean(liveCurrentUserId && event?.id),
    staleTime: 10_000,
    refetchOnMount: "always",
    retry: 1,
  });
  const isSaved = !shouldUseLiveSavedItems ? localBookmark.saved : localSaved ?? event?.saved ?? Boolean(event?.id && savedItemsQuery.data?.some((item) => item.entityType === "event" && item.entityId === event.id));
  const organizerUserId = event?.organizerId ?? "";
  const isLocalPreviewEvent = Boolean(isLocalEventId(event?.id) || isLocalEventId(eventId));
  const isOwnOrganizer = Boolean(event?.organizerId && (isSameLiveUserId(event.organizerId, currentUser.id) || isSameLiveUserId(event.organizerId, liveCurrentUserId)));
  const canRemoveLocalEvent = isLocalPreviewEvent && isOwnOrganizer;
  const canRemoveEvent = Boolean(isOwnOrganizer && (canRemoveLocalEvent || (usingLiveEvents && eventUsesLiveApi)));
  const eventRemoval = useEventRemoval(liveCurrentUserId, usingLiveEvents && eventUsesLiveApi, canRemoveEvent && !isCurrentUserLoading && !isCurrentUserError, JSON.stringify([authUserId, dataSourceMode, activeEventId]));
  const isDeletingEvent = eventRemoval.isPending(activeEventId);
  const canMessageOrganizer = Boolean(organizerUserId) && !isOwnOrganizer && !isOrganizerMessageSaving;
  const isPendingEvent = event?.status === "pending";
  const canRsvp = !isOwnOrganizer && event?.status !== "pending";
  const canOpenWaitlist = usingLiveEvents && eventUsesLiveApi && !isSyntheticEvent;
  const canOpenUpdates = usingLiveEvents && eventUsesLiveApi && !isSyntheticEvent;
  const useWaitlistForFullEvent = canOpenWaitlist && !isOwnOrganizer && !isGoing && Boolean(event && event.maxAttendees > 0 && attendeeCount >= event.maxAttendees);
  const rsvpBusy = shouldUseLiveSavedItems ? liveRsvpState.isPending(activeEventId) : localRsvpState.isPending(activeEventId);
  const rsvpError = shouldUseLiveSavedItems ? liveRsvpState.hasError(activeEventId) : localRsvpState.hasError(activeEventId);
  const rsvpDisabled = !canRsvp || rsvpBusy || (shouldUseLiveSavedItems ? liveRsvpState.blocked : localRsvpState.blocked);
  const isEventActionBusy = rsvpBusy || isSavedSaving || localBookmark.isPending || isDeletingEvent || isOrganizerMessageSaving;
  const hostOpenSpotCount = event ? Math.max(event.maxAttendees - attendeeCount, 0) : 0;
  const eventNotFound = isNotFoundError(liveEventQuery.error);
  const isLocalEventVisibilityLoading = !usingLiveEvents && Boolean(eventId) && localEventVisibilityStateQuery.isLoading;
  const eventTranslation = {
    memberId: authUserId ?? "",
    eligible: usingLiveEvents && eventUsesLiveApi && isPublicEventStatus(event?.status),
    isAccessible: () => translationAccount.isCurrent() && !isDeletingEvent && !isCurrentUserLoading && !isCurrentUserError
      && liveEventQuery.isSuccess && !liveEventQuery.isFetching && preferencesQuery.isSuccess && !preferencesQuery.isFetching
      && !excludedShareProfileIds.some((id) => isSameLiveUserId(id, organizerUserId)),
  };

  const handleRsvp = async () => {
    if (!event || rsvpDisabled) return;
    if (useWaitlistForFullEvent) {
      router.push({ pathname: "/event-waitlist", params: { eventId: event.id } });
      return;
    }
    if (!shouldUseLiveSavedItems) {
      setRsvpNotice(null);
      setSavedNotice(null);
      const result = await localRsvpState.toggle(event.id, event.isRsvp);
      if (result !== undefined) setRsvpNotice(result ? "RSVP saved" : "RSVP removed");
      return;
    }
    setRsvpNotice(null);
    setSavedNotice(null);
    const result = await liveRsvpState.toggle(sourceEvent ?? event);
    if (result !== undefined) setRsvpNotice(result ? "RSVP saved" : "RSVP removed");
  };

  const toggleSaved = async () => {
    if (isSavedSaving) return;
    if (!event) return;
    if (!shouldUseLiveSavedItems) {
      setSavedNotice(null);
      setRsvpNotice(null);
      const result = await localBookmark.toggle({ entityTitle: event.title, entityMeta: `${event.city} - ${event.date}`, route: "/event-detail" });
      if (result !== undefined) setSavedNotice(result ? "Event saved" : "Event removed from saved");
      return;
    }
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


  };

  const handleRemoveEvent = () => {
    if (!event || !canRemoveEvent || isEventActionBusy) return;
    eventRemoval.request(event, () => router.replace("/my-events"));
  };

  const handleHostUpdate = () => {
    if (!event || !isOwnOrganizer || !canOpenUpdates) return;
    router.push({ pathname: "/event-updates", params: { eventId: event.id } });
  };

  const handleMessageOrganizer = async () => {
    if (!event || !canMessageOrganizer || isEventActionBusy) return;
    const draftMessage = `Hi ${event.organizer}, I want to ask about ${event.title}.`;
    if (isSyntheticEvent) {
      openChat({
        userId: organizerUserId,
        userName: event.organizer,
        sharedEventId: event.id,
        sharedEventName: event.title,
        sharedEventImage: event.cover,
        draftMessage,
      });
      return;
    }
    if (!eventUsesLiveApi) {
      openChat({
        userId: organizerUserId,
        userName: event.organizer,
        sharedEventId: event.id,
        sharedEventName: event.title,
        sharedEventImage: event.cover,
        draftMessage,
      });
      return;
    }

    const attempt = beginMessageAction();
    if (!attempt) return;
    setRsvpNotice(null);
    setSavedNotice(null);
    try {
      const result = await startLiveConversationOrCreateMessageRequest(organizerUserId, liveCurrentUserId, attempt.isCurrent);
      if (!attempt.isCurrent()) return;
      if (result.mode === "conversation") {
        openChat({
          userId: organizerUserId,
          userName: event.organizer,
          sharedEventId: event.id,
          sharedEventName: event.title,
          sharedEventImage: event.cover,
          draftMessage,
        });
        return;
      }
      setSavedNotice(result.request.status === "pending"
        ? "Message request sent to organizer."
        : result.request.status === "accepted"
          ? "Message request accepted. You can start chatting now."
          : "This message request was declined.");
    } catch (error) {
      if (attempt.isCurrent()) setSavedNotice(error instanceof Error ? error.message : "Could not message organizer.");
    } finally {
      attempt.finish();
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
            {liveEventReadLoading || isLocalEventVisibilityLoading || localEventReadLoading ? "Loading event..." : !localEventReadError && eventNotFound ? "Event not found" : "Could not load event"}
          </Text>
          {localEventReadError ? <LocalEventFeedback readError fetching={localDraftEventsQuery.isFetching || localEventDetailQuery.isFetching || localEventVisibilityStateQuery.isFetching} onRetry={() => { void localDraftEventsQuery.refetch(); void localEventDetailQuery.refetch(); void localEventVisibilityStateQuery.refetch(); }} /> : <Text style={[styles.missingText, { color: colors.mutedForeground }]}>
            {liveEventReadLoading || isLocalEventVisibilityLoading || localEventReadLoading ? "Checking the latest event details." : eventNotFound ? "This event may have been removed or is not available." : liveEventQuery.isError ? "Connection unavailable. Go back and try again." : "This event may have been removed or is not available."}
          </Text>}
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
        <View style={[styles.hero, { paddingTop: topInset + 80 }]}>
          <Avatar uri={event.cover} name={event.title} style={[styles.cover, { backgroundColor: colors.secondary }]} />
          <LinearGradient colors={["rgba(0,0,0,0.08)", "rgba(0,0,0,0.72)"]} style={styles.heroOverlay} />
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to events" style={[styles.backButton, { top: topInset + 16 }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/events")}>
            <BackIcon size={21} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.heroContent}>
            <View style={styles.priceBadge}>
              <Ticket size={13} color="#FFFFFF" />
              <Text style={styles.priceText}>{event.price}</Text>
            </View>
            <EventTranslationField {...eventTranslation} kind="event" isSynthetic={isSyntheticEvent} id={event.id} parentId={event.organizerId} field="title" original={event.title} actionColor="#FFFFFF">
              {(text) => <Text translate={false} style={styles.title}>{text}</Text>}
            </EventTranslationField>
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
          {isPendingEvent && isOwnOrganizer ? (
            <View testID="event-pending-review" style={[styles.statusNoticeCard, { backgroundColor: colors.warning + "14", borderColor: colors.warning + "33" }]}>
              <ClipboardCheck size={17} color={colors.warning} />
              <Text style={[styles.statusNoticeText, { color: colors.warning }]}>This event is waiting for admin review before it appears publicly.</Text>
            </View>
          ) : null}
          {isSyntheticEvent ? (
            <View style={[styles.statusNoticeCard, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
              <ClipboardCheck size={17} color={colors.mutedForeground} />
              <Text style={[styles.statusNoticeText, { color: colors.mutedForeground }]}>AI test event. You can RSVP, save, share and send a test message. No real organizer receives it.</Text>
            </View>
          ) : null}
          <View style={styles.actionRow}>
            <TouchableOpacity testID="event-share" accessibilityRole="button" accessibilityLabel="Share event with match" accessibilityState={{ disabled: !shareTarget || isEventActionBusy, busy: isEventActionBusy }} aria-disabled={!shareTarget || isEventActionBusy} style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, (!shareTarget || isEventActionBusy) && styles.disabledAction]} activeOpacity={!shareTarget || isEventActionBusy ? 1 : 0.75} disabled={!shareTarget || isEventActionBusy} onPress={() => {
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
            </TouchableOpacity>
            {!isOwnOrganizer ? (
              <>
                <TouchableOpacity testID="event-save" accessibilityRole="button" accessibilityLabel={isSaved ? "Remove saved event" : "Save event"} accessibilityState={{ disabled: saveDisabled, busy: shouldUseLiveSavedItems ? isSavedSaving : localBookmark.isPending || localBookmark.query.isFetching }} aria-disabled={saveDisabled} style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, saveDisabled && styles.disabledAction]} activeOpacity={saveDisabled ? 1 : 0.75} onPress={toggleSaved} disabled={saveDisabled}>
                  <Bookmark size={18} color={isSaved ? colors.gold : colors.primary} fill={isSaved ? colors.gold : "transparent"} />
                </TouchableOpacity>
                <TouchableOpacity testID="event-report" accessibilityRole="button" accessibilityLabel="Report event" accessibilityState={{ disabled: isEventActionBusy, busy: isEventActionBusy }} aria-disabled={isEventActionBusy} disabled={isEventActionBusy} style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, isEventActionBusy && styles.disabledAction]} activeOpacity={isEventActionBusy ? 1 : 0.75} onPress={() => router.push({ pathname: "/report", params: { targetType: "event", targetId: event.id } })}>
                  <Flag size={18} color={colors.destructive} />
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity testID="event-delete" aria-busy={isDeletingEvent} accessibilityRole="button" accessibilityLabel={canRemoveEvent ? "Delete event" : "Event delete unavailable"} accessibilityState={{ disabled: !canRemoveEvent || isEventActionBusy, busy: isEventActionBusy }} aria-disabled={!canRemoveEvent || isEventActionBusy} disabled={!canRemoveEvent || isEventActionBusy} style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, (!canRemoveEvent || isEventActionBusy) && styles.disabledAction]} activeOpacity={!canRemoveEvent || isEventActionBusy ? 1 : 0.75} onPress={handleRemoveEvent}>
                <Trash2 size={18} color={colors.destructive} />
              </TouchableOpacity>
            )}
            <TouchableOpacity testID="event-rsvp" accessibilityRole="button" accessibilityLabel={useWaitlistForFullEvent ? "Event waitlist" : rsvpError ? "Retry" : canRsvp ? (isGoing ? "Remove event RSVP" : "RSVP to event") : "You are the event organizer"} accessibilityState={{ disabled: rsvpDisabled, busy: rsvpBusy }} aria-busy={rsvpBusy} aria-disabled={rsvpDisabled} style={[styles.primaryAction, { backgroundColor: canRsvp ? (isGoing ? colors.success : colors.primary) : colors.border }, rsvpDisabled && styles.disabledAction]} activeOpacity={rsvpDisabled ? 1 : 0.78} disabled={rsvpDisabled} onPress={handleRsvp}>
              {isGoing && canRsvp ? <Check size={17} color={colors.primaryButtonText} /> : null}
              <Text style={[styles.primaryActionText, { color: canRsvp ? colors.primaryButtonText : colors.mutedForeground }]}>{rsvpBusy ? "Saving..." : useWaitlistForFullEvent ? "Waitlist" : rsvpError ? "Retry" : canRsvp ? (isGoing ? "Going" : "RSVP") : "Organizer"}</Text>
            </TouchableOpacity>
          </View>

          <LocalRsvpFeedback readError={!shouldUseLiveSavedItems && localRsvpState.query.isError} writeError={shouldUseLiveSavedItems ? liveRsvpState.hasError(activeEventId) : localRsvpState.hasError(activeEventId)} fetching={!shouldUseLiveSavedItems && localRsvpState.query.isFetching} onRetry={() => { if (!shouldUseLiveSavedItems) void localRsvpState.query.refetch(); }} />

          {canOpenUpdates && !isOwnOrganizer && isGoing ? <TouchableOpacity testID="event-member-updates" accessibilityRole="button" accessibilityLabel="Event updates" accessibilityState={{ disabled: isEventActionBusy }} disabled={isEventActionBusy} onPress={() => { if (!isEventActionBusy) router.push({ pathname: "/event-updates", params: { eventId: event.id } }); }} style={[styles.noticeCard, { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, borderColor: colors.cardBorder }]}><Send size={18} color={colors.primary} /><Text style={[styles.noticeText, { color: colors.primary }]}>Event updates</Text></TouchableOpacity> : null}

          {canOpenWaitlist && !isOwnOrganizer ? <TouchableOpacity testID="event-member-waitlist" accessibilityRole="button" accessibilityLabel="Event waitlist" accessibilityState={{ disabled: isEventActionBusy }} disabled={isEventActionBusy} onPress={() => { if (!isEventActionBusy) router.push({ pathname: "/event-waitlist", params: { eventId: event.id } }); }} style={[styles.noticeCard, { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, borderColor: colors.cardBorder }]}><UserPlus size={18} color={colors.primary} /><Text style={[styles.noticeText, { color: colors.primary }]}>Waitlist</Text></TouchableOpacity> : null}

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
            <Avatar uri={event.organizerAvatar} name={event.organizer} style={[styles.organizerAvatar, { backgroundColor: colors.secondary }]} />
            <View style={styles.organizerInfo}>
              <View style={styles.organizerNameRow}>
                <Text translate={false} style={[styles.organizerName, { color: colors.foreground }]}>{event.organizer}</Text>
                <BadgeCheck size={14} color={colors.info} />
              </View>
              <Text style={[styles.organizerRole, { color: colors.mutedForeground }]}>Organizer</Text>
            </View>
            <TouchableOpacity testID="event-message-organizer" accessibilityRole="button" accessibilityLabel={isOwnOrganizer ? "This is your event listing" : "Message event organizer"} accessibilityState={{ disabled: !canMessageOrganizer || isEventActionBusy, busy: isEventActionBusy }} aria-disabled={!canMessageOrganizer || isEventActionBusy} style={[styles.messageButton, { backgroundColor: colors.secondary }, (!canMessageOrganizer || isEventActionBusy) && styles.disabledAction]} activeOpacity={!canMessageOrganizer || isEventActionBusy ? 1 : 0.75} disabled={!canMessageOrganizer || isEventActionBusy} onPress={() => void handleMessageOrganizer()}>
              <MessageCircle size={17} color={colors.primary} />
            </TouchableOpacity>
          </View>

        {!shouldUseLiveSavedItems && <LocalSavedFeedback readError={localBookmark.query.isError} writeError={localBookmark.error} fetching={localBookmark.query.isFetching} onRetry={() => { void localBookmark.query.refetch(); }} />}

          {rsvpNotice || savedNotice ? (
            <View style={[styles.noticeCard, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
              <Text style={[styles.noticeText, { color: colors.textSecondary }]}>{rsvpNotice ?? savedNotice}</Text>
            </View>
          ) : null}

          {isOwnOrganizer ? (
            <View testID="event-host-tools" style={[styles.hostToolsCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <View style={styles.hostToolsHeader}>
                <View style={[styles.hostToolsIcon, { backgroundColor: colors.primary + "16" }]}>
                  <ClipboardCheck size={18} color={colors.primary} />
                </View>
                <View style={styles.hostToolsTitleWrap}>
                  <Text style={[styles.hostToolsTitle, { color: colors.foreground }]}>Host tools</Text>
                </View>
              </View>

              <View style={styles.hostStatsRow}>
                <View style={[styles.hostStat, { backgroundColor: colors.secondary }]}>
                  <Text style={[styles.hostStatValue, { color: colors.foreground }]}>{attendeeCount}</Text>
                  <Text style={[styles.hostStatLabel, { color: colors.mutedForeground }]}>Going</Text>
                </View>
                <View style={[styles.hostStat, { backgroundColor: colors.secondary }]}>
                  <Text style={[styles.hostStatValue, { color: colors.foreground }]}>{hostOpenSpotCount}</Text>
                  <Text style={[styles.hostStatLabel, { color: colors.mutedForeground }]}>Open spots</Text>
                </View>
              </View>

              <View style={styles.hostActionRow}>
                <TouchableOpacity testID="event-host-check-in" accessibilityRole="button" accessibilityLabel="Event attendance" accessibilityState={{ disabled: !usingLiveEvents || !eventUsesLiveApi || isSyntheticEvent }} disabled={!usingLiveEvents || !eventUsesLiveApi || isSyntheticEvent} style={[styles.hostAction, { backgroundColor: colors.secondary }, (!usingLiveEvents || !eventUsesLiveApi || isSyntheticEvent) && styles.disabledAction]} activeOpacity={0.78} onPress={() => { if (usingLiveEvents && eventUsesLiveApi && !isSyntheticEvent && isOwnOrganizer) router.push({ pathname: "/event-attendance", params: { eventId: event.id } }); }}>
                  <Check size={15} color={colors.primary} />
                  <Text style={[styles.hostActionText, { color: colors.primary }]}>Attendance</Text>
                </TouchableOpacity>
                <TouchableOpacity testID="event-host-waitlist" accessibilityRole="button" accessibilityLabel="Event waitlist" accessibilityState={{ disabled: !canOpenWaitlist }} disabled={!canOpenWaitlist} style={[styles.hostAction, { backgroundColor: colors.secondary }, !canOpenWaitlist && styles.disabledAction]} activeOpacity={0.78} onPress={() => { if (canOpenWaitlist && isOwnOrganizer) router.push({ pathname: "/event-waitlist", params: { eventId: event.id } }); }}>
                  <UserPlus size={15} color={colors.primary} />
                  <Text style={[styles.hostActionText, { color: colors.primary }]}>Waitlist</Text>
                </TouchableOpacity>
                <TouchableOpacity testID="event-host-send-update" accessibilityRole="button" accessibilityLabel="Send event update" accessibilityState={{ disabled: !canOpenUpdates }} aria-disabled={!canOpenUpdates} disabled={!canOpenUpdates} style={[styles.hostAction, { backgroundColor: colors.secondary }, !canOpenUpdates && styles.disabledAction]} activeOpacity={0.78} onPress={handleHostUpdate}>
                  <MessageCircle size={15} color={colors.primary} />
                  <Text style={[styles.hostActionText, { color: colors.primary }]}>Update</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>About this event</Text>
            <EventTranslationField {...eventTranslation} kind="event" isSynthetic={isSyntheticEvent} id={event.id} parentId={event.organizerId} field="description" original={event.description}>
              {(text) => <Text translate={false} style={[styles.description, { color: colors.textSecondary }]}>{text}</Text>}
            </EventTranslationField>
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
  missingTitle: { fontSize: 20, fontWeight: "800" as const, textAlign: "center" as const },
  missingText: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  missingButton: { borderRadius: 8, paddingHorizontal: 22, paddingVertical: 12, marginTop: 4 },
  missingButtonText: { fontSize: 14, fontWeight: "700" as const },
  hero: { minHeight: 330, position: "relative", justifyContent: "flex-end", paddingBottom: 20, paddingHorizontal: 18 },
  cover: { ...StyleSheet.absoluteFill },
  heroOverlay: { ...StyleSheet.absoluteFill },
  backButton: { position: "absolute", top: 16, left: 16, width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(0,0,0,0.34)", alignItems: "center", justifyContent: "center" },
  heroContent: { gap: 10 },
  priceBadge: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.2)", paddingHorizontal: 10, paddingVertical: 6 },
  priceText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" as const },
  title: { color: "#FFFFFF", fontSize: 24, lineHeight: 36, fontWeight: "800" as const },
  metaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  metaText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" as const },
  metaDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.75)" },
  body: { padding: 16, paddingBottom: 92, gap: 16 },
  statusNoticeCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 8 },
  statusNoticeText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "700" as const },
  infoCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 14, gap: 13 },
  infoRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  infoTextWrap: { flex: 1 },
  infoTitle: { fontSize: 14, fontWeight: "700" as const },
  infoSubtitle: { fontSize: 12, fontWeight: "700" as const, marginTop: 2 },
  organizerCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 12, flexDirection: "row", alignItems: "center", gap: 11 },
  organizerAvatar: { width: 48, height: 48, borderRadius: 16 },
  organizerInfo: { flex: 1 },
  organizerNameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  organizerName: { flexShrink: 1, fontSize: 15, fontWeight: "700" as const },
  organizerRole: { fontSize: 12, fontWeight: "700" as const, marginTop: 2 },
  messageButton: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  section: { gap: 7 },
  sectionTitle: { fontSize: 18, fontWeight: "700" as const },
  description: { fontSize: 14, lineHeight: 22 },
  noticeCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "700" as const },
  hostToolsCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 14, gap: 13 },
  hostToolsHeader: { flexDirection: "row", alignItems: "center", gap: 11 },
  hostToolsIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  hostToolsTitleWrap: { flex: 1 },
  hostToolsTitle: { fontSize: 16, fontWeight: "700" as const },
  hostStatsRow: { flexDirection: "row", gap: 8 },
  hostStat: { flex: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 10, alignItems: "center", justifyContent: "center", minHeight: 68 },
  hostStatValue: { fontSize: 18, fontWeight: "700" as const },
  hostStatLabel: { fontSize: 12, fontWeight: "700" as const, marginTop: 3, textAlign: "center" as const },
  hostActionRow: { flexDirection: "row", gap: 8 },
  hostAction: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 5, paddingHorizontal: 8 },
  hostActionText: { fontSize: 12, fontWeight: "700" as const },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 },
  disabledAction: { opacity: 0.5 },
  iconAction: { width: 46, height: 46, borderWidth: StyleSheet.hairlineWidth, borderRadius: 23, alignItems: "center", justifyContent: "center" },
  primaryAction: { flex: 1, minWidth: 0, minHeight: 46, borderRadius: 999, paddingVertical: 10, paddingHorizontal: 10, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  primaryActionText: { flexShrink: 1, textAlign: "center", color: "#FFFFFF", fontSize: 14, fontWeight: "700" as const },
});
