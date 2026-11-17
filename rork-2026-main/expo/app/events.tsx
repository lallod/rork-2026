import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, StyleSheet, FlatList, ScrollView, Platform } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Stack, router, useIsFocused } from "expo-router";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BadgeCheck, Calendar, Check, ChevronRight, Clock, MapPin, Plus, Search, Star, Ticket, Users, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import type { Event } from "@/types/domain";
import AppBottomNav from "@/components/AppBottomNav";
import Avatar from "@/components/Avatar";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { fetchLiveEventCategories, getDefaultEventCategoryLabels } from "@/lib/api/events";
import { readEventDiscoveryPage } from "@/lib/events/eventDiscoveryRead";
import { queryKeys } from "@/lib/api/queryKeys";
import { useAppData } from "@/contexts/AppDataContext";
import { prioritizeDiscoveryCity } from "@/lib/settings/discoveryCity";
import { useDiscoveryCity } from "@/lib/settings/useDiscoveryCity";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { LONG_LIST_PERFORMANCE_PROPS } from "@/lib/ui/listPerformance";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import LocalEventFeedback from "@/components/LocalEventFeedback";
import { useLocalEventRsvps } from "@/lib/events/useLocalEventRsvps";
import { useLiveEventRsvps } from "@/lib/events/useLiveEventRsvps";
import LocalRsvpFeedback from "@/components/LocalRsvpFeedback";
import { fetchLocalEventVisibilityState } from "@/lib/events/localEventVisibilityState";
import { getPublicEvents } from "@/lib/events/publicEventVisibility";
import { EventTranslationField } from "@/components/translation/SyntheticEventTranslation";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { fetchLiveUserPreferences } from "@/lib/api/settings";
import { getApiBaseUrl } from "@/lib/api/client";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { isProfileHiddenOrBlocked } from "@/lib/safety/profileVisibility";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";

const BASE_CATEGORY_FILTERS = ["All", ...getDefaultEventCategoryLabels()];
const EVENTS_PAGE_SIZE = 20;

function HeaderContent() {
  const { colors } = useTheme();
  return (
    <>
      <View style={styles.headerTitleWrap}>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Events</Text>
      </View>
      <View style={styles.headerActions}>
        <TouchableOpacity testID="events-my-events" accessibilityRole="button" style={[styles.headerIconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} accessibilityLabel="Manage my events" onPress={() => router.push("/my-events")}>
          <Calendar size={18} color={colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity testID="events-search-button" accessibilityRole="button" style={[styles.headerIconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} accessibilityLabel="Open event search" onPress={() => router.push({ pathname: "/search", params: { filter: "events" } })}>
          <Search size={18} color={colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity testID="events-create-event" accessibilityRole="button" style={[styles.headerIconButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} accessibilityLabel="Create event" onPress={() => router.push("/create-event")}>
          <Plus size={18} color={colors.primaryButtonText} />
        </TouchableOpacity>
      </View>
    </>
  );
}

type EventCardProps = {
  item: Event;
  isRsvpPending: boolean;
  rsvpDisabled: boolean;
  rsvpError: boolean;
  onToggleRsvp: (id: string) => void;
  translation: Pick<React.ComponentProps<typeof EventTranslationField>, "memberId" | "eligible" | "isAccessible">;
};

function EventCard({ item, isRsvpPending, rsvpDisabled, rsvpError, onToggleRsvp, translation }: EventCardProps) {
  const { colors } = useTheme();
  const fillPercent = Math.min((item.attendees / item.maxAttendees) * 100, 100);
  const openEventDetail = () => router.push({ pathname: "/event-detail", params: { eventId: item.id } });

  return (
    <View testID={`event-card-${item.id}`} style={[styles.eventCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <TouchableOpacity testID={`event-open-${item.id}`} accessibilityRole="button" accessibilityLabel={`Open event image for ${item.title}`} activeOpacity={0.84} onPress={openEventDetail}>
        <Avatar uri={item.cover} name={item.title} style={[styles.eventCoverSmall, { backgroundColor: colors.secondary }]} transition={Platform.OS === "web" ? 0 : 200} />
      </TouchableOpacity>
      <View style={styles.eventBody}>
        <EventTranslationField {...translation} kind="event" isSynthetic={item.isSynthetic} id={item.id} parentId={item.organizerId}
          field="title" original={item.title} compact>
          {(text) => <TouchableOpacity style={styles.eventTextLink} accessibilityRole="button" accessibilityLabel={`Open event details for ${item.title}`} activeOpacity={0.84} onPress={openEventDetail}>
          <View style={styles.eventTopRow}>
            <View style={[styles.eventDatePill, { backgroundColor: colors.accent + "14" }]}>
              <Text style={[styles.eventDateMonth, { color: colors.accent }]}>{item.date.split(" ")[0]}</Text>
              <Text style={[styles.eventDateDay, { color: colors.foreground }]}>{item.date.split(" ")[1]?.replace(",", "")}</Text>
            </View>
            <View style={styles.eventInfo}>
              <Text translate={false} style={[styles.eventTitle, { color: colors.foreground }]} numberOfLines={1}>{text}</Text>
              <View style={styles.eventDetailRow}>
                <Clock size={11} color={colors.mutedForeground} />
                <Text style={[styles.eventDetailText, { color: colors.mutedForeground }]}>{item.time}</Text>
                <View style={[styles.eventDetailDot, { backgroundColor: colors.mutedForeground }]} />
                <MapPin size={11} color={colors.mutedForeground} />
                <Text style={[styles.eventDetailText, { color: colors.mutedForeground }]} numberOfLines={1}>{item.city}</Text>
              </View>
            </View>
          </View>
          </TouchableOpacity>}
        </EventTranslationField>
        <EventTranslationField {...translation} kind="event" isSynthetic={item.isSynthetic} id={item.id} parentId={item.organizerId}
          field="description" original={item.description} compact>
          {(text) => <TouchableOpacity style={styles.eventTextLink} accessibilityRole="button" accessibilityLabel={`Open event description for ${item.title}`} activeOpacity={0.84} onPress={openEventDetail}>
            <Text translate={false} style={[styles.eventDescription, { color: colors.textSecondary }]} numberOfLines={2}>{text}</Text>
          </TouchableOpacity>}
        </EventTranslationField>
        <View style={styles.eventFooter}>
          <View style={styles.eventFooterLeft}>
            <View style={[styles.attendeeBar, { backgroundColor: colors.border }]}>
              <View style={[styles.attendeeFill, { width: `${fillPercent}%`, backgroundColor: colors.primary }]} />
            </View>
            <View style={styles.attendeeRow}>
              <Users size={11} color={colors.mutedForeground} />
              <Text style={[styles.attendeeText, { color: colors.mutedForeground }]}>{item.attendees}/{item.maxAttendees}</Text>
            </View>
          </View>
          <TouchableOpacity
            testID={`event-rsvp-${item.id}`}
            accessibilityRole="button"
            accessibilityLabel={rsvpError ? "Retry" : item.isRsvp ? `Remove RSVP for ${item.title}` : `RSVP to ${item.title}`}
            accessibilityState={{ disabled: rsvpDisabled, busy: isRsvpPending }}
            aria-busy={isRsvpPending}
            aria-disabled={rsvpDisabled}
            disabled={rsvpDisabled}
            style={[styles.rsvpBtn, { backgroundColor: colors.primary }, item.isRsvp && { backgroundColor: colors.success + "18", borderColor: colors.success + "33", borderWidth: 1 }, rsvpDisabled && styles.disabledAction]}
            onPress={() => onToggleRsvp(item.id)}
            activeOpacity={rsvpDisabled ? 1 : 0.75}
          >
            {item.isRsvp && !rsvpError ? <Check size={14} color={colors.success} /> : <ChevronRight size={14} color={isRsvpPending ? colors.mutedForeground : colors.primaryButtonText} />}
            <Text style={[styles.rsvpText, { color: item.isRsvp ? colors.success : isRsvpPending ? colors.mutedForeground : colors.primaryButtonText }]}>{isRsvpPending ? "Saving..." : rsvpError ? "Retry" : item.isRsvp ? "Going" : "RSVP"}</Text>
          </TouchableOpacity>
        </View>
      </View>
      <LocalRsvpFeedback readError={false} writeError={rsvpError} fetching={false} onRetry={() => undefined} />
    </View>
  );
}

function FeaturedEventCard({ item, isRsvpPending, rsvpDisabled, rsvpError, onToggleRsvp, translation }: EventCardProps) {
  const { colors } = useTheme();
  const openEventDetail = () => router.push({ pathname: "/event-detail", params: { eventId: item.id } });
  return <View style={styles.featuredSection}>
    <View testID={`event-featured-card-${item.id}`} style={styles.featuredCard}>
      <View style={styles.featuredOpenArea}>
        <TouchableOpacity testID={`event-featured-open-${item.id}`} accessibilityRole="button" accessibilityLabel={`Open event ${item.title}`}
          style={StyleSheet.absoluteFill} activeOpacity={0.86} onPress={openEventDetail}>
          <Avatar uri={item.cover} name={item.title} style={[styles.featuredImage, { backgroundColor: colors.secondary }]} transition={Platform.OS === "web" ? 0 : 200} />
          <LinearGradient colors={["transparent", "rgba(16,23,19,0.34)", "rgba(16,23,19,0.96)"]} locations={[0, 0.42, 1]} style={styles.featuredGradient} />
        </TouchableOpacity>
        <View pointerEvents="none" style={styles.featuredTopBadges}>
          <View style={[styles.featuredBadge, { backgroundColor: colors.warning + "33", borderColor: colors.warning + "4D" }]}>
            <Star size={11} color={colors.warning} fill={colors.warning} />
            <Text style={[styles.featuredBadgeText, { color: colors.warning }]}>Featured</Text>
          </View>
          <View style={[styles.featuredPriceBadge, { backgroundColor: item.price === "Free" ? colors.success + "E6" : colors.primary + "E6" }]}>
            <Ticket size={11} color="#FFFFFF" />
            <Text style={styles.featuredPriceText}>{item.price}</Text>
          </View>
        </View>
        <View pointerEvents="box-none" style={styles.featuredContent}>
          <EventTranslationField {...translation} kind="event" isSynthetic={item.isSynthetic} id={item.id} parentId={item.organizerId}
            field="title" original={item.title} compact actionColor="#FFFFFF">
            {(text) => <TouchableOpacity style={styles.eventTextLink} accessibilityRole="button" accessibilityLabel={`Open event details for ${item.title}`} onPress={openEventDetail} activeOpacity={0.86}>
              <Text translate={false} style={styles.featuredTitle} numberOfLines={2}>{text}</Text>
            </TouchableOpacity>}
          </EventTranslationField>
          <EventTranslationField {...translation} kind="event" isSynthetic={item.isSynthetic} id={item.id} parentId={item.organizerId}
            field="description" original={item.description} compact actionColor="#FFFFFF">
            {(text) => <TouchableOpacity style={styles.eventTextLink} accessibilityRole="button" accessibilityLabel={`Open event description for ${item.title}`} onPress={openEventDetail} activeOpacity={0.86}>
              <Text translate={false} style={styles.featuredDescription} numberOfLines={2}>{text}</Text>
            </TouchableOpacity>}
          </EventTranslationField>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Open event information for ${item.title}`} onPress={openEventDetail} activeOpacity={0.86}>
            <View style={styles.featuredMeta}>
              <View style={styles.featuredMetaItem}><Calendar size={13} color={colors.accent} /><Text style={styles.featuredMetaText}>{item.date}</Text></View>
              <View style={styles.featuredMetaDot} />
              <View style={styles.featuredMetaItem}><MapPin size={13} color={colors.accent} /><Text style={styles.featuredMetaText}>{item.city}</Text></View>
            </View>
            <View style={styles.featuredBottom}>
              <View style={styles.organizerRow}>
                <Avatar uri={item.organizerAvatar} name={item.organizer} style={styles.organizerAvatar} />
                <View>
                  <Text translate={false} style={styles.organizerName}>{item.organizer}</Text>
                  <View style={styles.organizerVerified}><BadgeCheck size={11} color={colors.info} /><Text style={styles.organizerLabel}>Organizer</Text></View>
                </View>
              </View>
            </View>
          </TouchableOpacity>
        </View>
      </View>
      <TouchableOpacity testID={`event-featured-rsvp-${item.id}`} accessibilityRole="button" accessibilityLabel={rsvpError ? "Retry" : item.isRsvp ? `Remove RSVP for ${item.title}` : `RSVP to ${item.title}`} accessibilityState={{ disabled: rsvpDisabled, busy: isRsvpPending }} aria-busy={isRsvpPending} aria-disabled={rsvpDisabled} disabled={rsvpDisabled} style={[styles.featuredRsvpBtn, styles.featuredRsvpFloating, { backgroundColor: colors.primary }, item.isRsvp && { backgroundColor: colors.success + "26", borderWidth: 1, borderColor: colors.success + "4D" }, rsvpDisabled && styles.disabledAction]} onPress={() => onToggleRsvp(item.id)} activeOpacity={rsvpDisabled ? 1 : 0.75}>
        {item.isRsvp && <Check size={14} color={colors.success} />}
        <Text style={[styles.featuredRsvpText, item.isRsvp && { color: colors.success }, isRsvpPending && { color: colors.mutedForeground }]}>{isRsvpPending ? "Saving..." : rsvpError ? "Retry" : item.isRsvp ? "Going" : "RSVP"}</Text>
      </TouchableOpacity>
    </View>
    <LocalRsvpFeedback readError={false} writeError={rsvpError} fetching={false} onRetry={() => undefined} />
  </View>;
}

function applyLocalRsvpOverrides(sourceEvents: Event[], overrides?: Record<string, boolean>) {
  if (!overrides) {
    return sourceEvents;
  }

  return sourceEvents.map((event) => {
    const storedRsvp = overrides[event.id];
    if (typeof storedRsvp !== "boolean" || storedRsvp === event.isRsvp) {
      return event;
    }

    return {
      ...event,
      isRsvp: storedRsvp,
      attendees: storedRsvp ? event.attendees + 1 : Math.max(0, event.attendees - 1),
    };
  });
}

function normalizeTestIdValue(value: string) {
  return value.trim().toLowerCase().replace(/^#+/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "value";
}

function normalizeSearchText(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export default function EventsScreen() {
  const { colors } = useTheme();
  const { dataSourceMode, authUserId } = useAppAccess();
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const usingLiveEvents = dataSourceMode === "live";
  const liveCurrentUserId = usingLiveEvents && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const insets = useSafeAreaInsets();
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const liveEventsParams = useMemo(() => ({
    category: selectedCategory === "All" ? undefined : selectedCategory,
    query: searchQuery.trim(),
    limit: EVENTS_PAGE_SIZE,
    offset: 0,
  }), [searchQuery, selectedCategory]);
  const liveEventsFiltersKey = JSON.stringify(liveEventsParams);
  const translationRuntime = useMemberTranslation();
  const eventsFocused = useIsFocused();
  const translationScope = JSON.stringify([authUserId, dataSourceMode, liveEventsFiltersKey, searchQuery, eventsFocused]);
  const translationAccount = useSettingsAccount(liveCurrentUserId, translationScope);
  const translationPreferencesQuery = useQuery({
    queryKey: queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode),
    queryFn: () => fetchLiveUserPreferences(liveCurrentUserId),
    enabled: Boolean(translationRuntime) && usingLiveEvents && eventsFocused && !isCurrentUserLoading && !isCurrentUserError
      && isSameLiveUserId(authUserId, liveCurrentUserId) && isSupabaseAuthEnabled() && !getApiBaseUrl(),
    staleTime: 10_000,
    retry: false,
  });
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
    enabled: !usingLiveEvents,
    refetchOnMount: "always",
    staleTime: 0,
  });
  const liveEventsQuery = useInfiniteQuery({
    queryKey: queryKeys.events.livePaged(liveEventsFiltersKey, liveCurrentUserId),
    queryFn: ({ pageParam, signal }) => readEventDiscoveryPage({ ...liveEventsParams, offset: pageParam }, liveCurrentUserId, signal),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => lastPage.length >= EVENTS_PAGE_SIZE ? pages.reduce((count, page) => count + page.length, 0) : undefined,
    enabled: usingLiveEvents && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
    retry: false,
  });
  const liveEventCategoriesQuery = useQuery({
    queryKey: queryKeys.events.categories,
    queryFn: fetchLiveEventCategories,
    enabled: usingLiveEvents,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const isLocalEventVisibilityStateLoading = !usingLiveEvents && localEventVisibilityStateQuery.isLoading;
  const localEventReadError = !usingLiveEvents && (localDraftEventsQuery.isError || localEventVisibilityStateQuery.isError);
  const sourceEvents = useMemo(() => {
    if (usingLiveEvents) {
      const seen = new Set<string>();
      return (liveEventsQuery.data?.pages.flat() ?? []).filter((event) => {
        if (seen.has(event.id)) return false;
        seen.add(event.id);
        return true;
      });
    }
    if (isLocalEventVisibilityStateLoading || localEventReadError) {
      return [];
    }
    return getPublicEvents(localDraftEventsQuery.data ?? [], localEventVisibilityStateQuery.data);
  }, [isLocalEventVisibilityStateLoading, localEventReadError, liveEventsQuery.data, localDraftEventsQuery.data, localEventVisibilityStateQuery.data, usingLiveEvents]);
  const sourceEventIdsKey = useMemo(() => JSON.stringify(sourceEvents.map((event) => event.id).sort()), [sourceEvents]);
  const localRsvpState = useLocalEventRsvps(liveCurrentUserId, !usingLiveEvents, sourceEventIdsKey);
  const liveRsvpState = useLiveEventRsvps(liveCurrentUserId, usingLiveEvents && !isCurrentUserLoading, JSON.stringify([authUserId, liveEventsFiltersKey]));
  const events = usingLiveEvents ? sourceEvents.map(liveRsvpState.apply) : applyLocalRsvpOverrides(sourceEvents, localRsvpState.values);
  const isLoadingMoreEvents = liveEventsQuery.isFetchingNextPage;
  const hasMoreLiveEvents = liveEventsQuery.hasNextPage;
  const statusNotice = usingLiveEvents && liveEventsQuery.isFetchNextPageError ? "Could not load more events." : null;
  const loadMoreLiveEvents = useCallback(() => {
    if (!usingLiveEvents || !liveCurrentUserId || !liveEventsQuery.hasNextPage || liveEventsQuery.isFetching || liveEventsQuery.isFetchNextPageError) return;
    void liveEventsQuery.fetchNextPage({ cancelRefetch: false }).catch(() => undefined);
  }, [liveCurrentUserId, liveEventsQuery, usingLiveEvents]);
  const retryLiveEvents = useCallback(() => {
    if (!usingLiveEvents || !liveCurrentUserId || liveEventsQuery.isFetching) return;
    if (liveEventsQuery.isFetchNextPageError) {
      void liveEventsQuery.fetchNextPage({ cancelRefetch: false }).catch(() => undefined);
    } else {
      void liveEventsQuery.refetch({ cancelRefetch: false }).catch(() => undefined);
    }
  }, [liveCurrentUserId, liveEventsQuery, usingLiveEvents]);

  const categoryFilters = useMemo(() => {
    const liveCategoryFilters = usingLiveEvents && liveEventCategoriesQuery.data?.length
      ? ["All", ...liveEventCategoriesQuery.data]
      : BASE_CATEGORY_FILTERS;
    const filterSourceEvents = [...sourceEvents, ...events];
    const eventCategories = Array.from(new Set(filterSourceEvents.map((event) => event.category).filter((category) => normalizeSearchText(category).length > 0)));
    if (selectedCategory !== "All" && normalizeSearchText(selectedCategory).length > 0 && !eventCategories.some((category) => normalizeSearchText(category) === normalizeSearchText(selectedCategory))) {
      eventCategories.push(selectedCategory);
    }
    const orderedBaseCategories = liveCategoryFilters
      .filter((category) => category !== "All")
      .filter((category) => usingLiveEvents || eventCategories.some((eventCategory) => normalizeSearchText(eventCategory) === normalizeSearchText(category)));
    const extraCategories = eventCategories.filter((eventCategory) => !liveCategoryFilters.some((category) => normalizeSearchText(category) === normalizeSearchText(eventCategory)));
    return ["All", ...orderedBaseCategories, ...extraCategories];
  }, [events, liveEventCategoriesQuery.data, selectedCategory, sourceEvents, usingLiveEvents]);

  useEffect(() => {
    if (!categoryFilters.includes(selectedCategory)) {
      setSelectedCategory("All");
    }
  }, [categoryFilters, selectedCategory]);

  const discoveryCity = useDiscoveryCity();
  const filteredEvents = useMemo(() => {
    const normalizedQuery = normalizeSearchText(searchQuery);
    const normalizedSelectedCategory = normalizeSearchText(selectedCategory);
    const matchingEvents = events.filter((event) => {
      const matchesCategory = selectedCategory === "All" || normalizeSearchText(event.category) === normalizedSelectedCategory;
      const matchesQuery = !normalizedQuery
        || normalizeSearchText(event.title).includes(normalizedQuery)
        || normalizeSearchText(event.description).includes(normalizedQuery)
        || normalizeSearchText(event.city).includes(normalizedQuery)
        || normalizeSearchText(event.location).includes(normalizedQuery)
        || normalizeSearchText(event.category).includes(normalizedQuery)
        || normalizeSearchText(event.organizer).includes(normalizedQuery)
        || normalizeSearchText(event.price).includes(normalizedQuery)
        || normalizeSearchText(event.date).includes(normalizedQuery)
        || normalizeSearchText(event.time).includes(normalizedQuery);
      return matchesCategory && matchesQuery;
    });
    return prioritizeDiscoveryCity(matchingEvents, discoveryCity, (event) => event);
  }, [discoveryCity, events, searchQuery, selectedCategory]);

  const featuredEvent = filteredEvents[0];
  const regularEvents = filteredEvents.slice(1);
  const isEventsLoading = usingLiveEvents ? liveEventsQuery.isLoading : localDraftEventsQuery.isLoading || isLocalEventVisibilityStateLoading || localRsvpState.query.isLoading;
  const hasActiveEventFilter = selectedCategory !== "All" || searchQuery.trim().length > 0;
  const emptyEventsTitle = isEventsLoading
    ? "Loading events..."
    : liveEventsQuery.isError || localEventReadError
      ? "Could not load events"
      : hasActiveEventFilter
        ? "No events match this search"
        : "No events yet";
  const emptyEventsText = localEventReadError
    ? "Could not load events on this device. Your saved data has not been changed."
    : liveEventsQuery.isError
    ? "Connection unavailable. Try again in a moment."
    : isEventsLoading
      ? "Checking the latest events and RSVP status."
      : hasActiveEventFilter
        ? "Try another category, city or search."
        : "New public events will appear here.";
  const eventsSectionTitle = featuredEvent
    ? selectedCategory === "All" ? "More Events" : `More ${selectedCategory} Events`
    : selectedCategory === "All" ? "Upcoming Events" : `${selectedCategory} Events`;

  const toggleRsvp = useCallback((eventId: string) => {
    const currentEvent = sourceEvents.find((event) => event.id === eventId);
    if (!currentEvent) return;
    if (usingLiveEvents) { void liveRsvpState.toggle(currentEvent); return; }
    void localRsvpState.toggle(eventId, currentEvent.isRsvp);
  }, [sourceEvents, liveRsvpState, localRsvpState, usingLiveEvents]);

  const rsvpState = usingLiveEvents ? liveRsvpState : localRsvpState;
  const isEventTranslationAccessible = useCallback((item: Event, synthetic = false) => usingLiveEvents && eventsFocused && translationAccount.isCurrent()
    && !isCurrentUserLoading && !isCurrentUserError && isSameLiveUserId(authUserId, liveCurrentUserId)
    && liveEventsQuery.isSuccess && !liveEventsQuery.isFetching
    && translationPreferencesQuery.isSuccess && !translationPreferencesQuery.isFetching
    && Boolean(item.organizerId) && Boolean(item.isSynthetic) === synthetic && item.status === "published"
    && !isProfileHiddenOrBlocked(item.organizerId, translationPreferencesQuery.data?.hiddenProfileIds ?? [], translationPreferencesQuery.data?.blockedProfileIds ?? [])
    && filteredEvents.includes(item)
    && sourceEvents.some((source) => source.id === item.id && source.organizerId === item.organizerId
      && source.title === item.title && source.description === item.description && source.status === "published" && Boolean(source.isSynthetic) === synthetic),
  [authUserId, eventsFocused, filteredEvents, isCurrentUserError, isCurrentUserLoading, liveCurrentUserId, liveEventsQuery.isFetching,
    liveEventsQuery.isSuccess, sourceEvents, translationAccount, translationPreferencesQuery.data, translationPreferencesQuery.isFetching,
    translationPreferencesQuery.isSuccess, usingLiveEvents]);
  const renderEvent = useCallback(({ item }: { item: Event }) => (
    <EventCard key={JSON.stringify([translationScope, item.id])} item={item} isRsvpPending={rsvpState.isPending(item.id)} rsvpDisabled={rsvpState.blocked || rsvpState.isPending(item.id)} rsvpError={rsvpState.hasError(item.id)} onToggleRsvp={toggleRsvp}
      translation={{ memberId: authUserId ?? "", eligible: usingLiveEvents && item.status === "published", isAccessible: () => isEventTranslationAccessible(item, item.isSynthetic === true) }} />
  ), [authUserId, isEventTranslationAccessible, rsvpState, toggleRsvp, translationScope, usingLiveEvents]);
  const featuredRsvpPending = Boolean(featuredEvent && rsvpState.isPending(featuredEvent.id));
  const featuredRsvpDisabled = featuredRsvpPending || rsvpState.blocked;

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      {Platform.OS === "web" ? (
        <View style={[styles.customHeader, { paddingTop: insets.top + 4, backgroundColor: colors.glass }]}>
          <HeaderContent />
        </View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.customHeader, { paddingTop: insets.top + 4 }]}>
          <HeaderContent />
        </BlurView>
      )}

      <FlatList
        {...LONG_LIST_PERFORMANCE_PROPS}
        data={regularEvents}
        keyExtractor={(item) => item.id}
        renderItem={renderEvent}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        onEndReached={loadMoreLiveEvents}
        onEndReachedThreshold={0.45}
        ListHeaderComponent={
          <View>
            <View style={styles.searchContainer}>
              <View style={[styles.searchBar, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <Search size={17} color={colors.mutedForeground} />
              <TextInput testID="events-search-input" accessibilityLabel="Search events" style={[styles.searchInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]} placeholder="Search events, city or category..." placeholderTextColor={colors.mutedForeground} value={searchQuery} onChangeText={setSearchQuery} maxLength={120} />
                {searchQuery.length > 0 && <TouchableOpacity testID="events-clear-search" accessibilityRole="button" accessibilityLabel="Clear event search" style={styles.searchClearButton} onPress={() => setSearchQuery("")} activeOpacity={0.6}><X size={17} color={colors.mutedForeground} /></TouchableOpacity>}
              </View>
            </View>

            {!usingLiveEvents && <LocalRsvpFeedback readError={localRsvpState.query.isError} fetching={localRsvpState.query.isFetching} onRetry={() => { void localRsvpState.query.refetch(); }} />}
            <LocalEventFeedback readError={localEventReadError} fetching={localDraftEventsQuery.isFetching || localEventVisibilityStateQuery.isFetching} onRetry={() => { void localDraftEventsQuery.refetch(); void localEventVisibilityStateQuery.refetch(); }} />

            {usingLiveEvents && liveEventsQuery.isError && (
              <View style={[styles.statusNotice, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
                <Text style={[styles.statusNoticeText, { color: colors.destructive }]}>{statusNotice ?? "Could not load events"}</Text>
                <TouchableOpacity testID="events-retry" accessibilityRole="button" accessibilityLabel="Retry" accessibilityState={{ disabled: liveEventsQuery.isFetching, busy: liveEventsQuery.isFetching }} disabled={liveEventsQuery.isFetching} style={[styles.retryButton, { borderColor: colors.destructive }]} onPress={retryLiveEvents}>
                  <Text style={[styles.retryText, { color: colors.destructive }]}>{liveEventsQuery.isFetching ? "Loading events..." : "Retry"}</Text>
                </TouchableOpacity>
              </View>
            )}

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filtersScroller} contentContainerStyle={styles.filtersRow}>
              {categoryFilters.map((category) => (
                <TouchableOpacity key={category} testID={`events-category-${normalizeTestIdValue(category)}`} accessibilityRole="radio" accessibilityLabel={`Filter events by ${category}`} accessibilityState={{ checked: selectedCategory === category }} aria-checked={selectedCategory === category} style={[styles.filterChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedCategory === category && { backgroundColor: colors.primary, borderColor: colors.primary }]} onPress={() => setSelectedCategory(category)} activeOpacity={0.75}>
                  <Text style={[styles.filterChipText, { color: selectedCategory === category ? colors.primaryButtonText : colors.foreground }]}>{category}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {featuredEvent && (
              <FeaturedEventCard key={JSON.stringify([translationScope, featuredEvent.id])} item={featuredEvent}
                isRsvpPending={featuredRsvpPending} rsvpDisabled={featuredRsvpDisabled}
                rsvpError={rsvpState.hasError(featuredEvent.id)} onToggleRsvp={toggleRsvp}
                translation={{ memberId: authUserId ?? "", eligible: usingLiveEvents && featuredEvent.status === "published", isAccessible: () => isEventTranslationAccessible(featuredEvent, featuredEvent.isSynthetic === true) }} />
            )}

            {regularEvents.length > 0 ? (
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{eventsSectionTitle}</Text>
                <Text style={[styles.sectionCount, { color: colors.primary }]}>{regularEvents.length}</Text>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={filteredEvents.length === 0 && !(usingLiveEvents && liveEventsQuery.isError) ? (
          <View style={styles.emptyState}>
            <Calendar size={40} color={colors.border} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{emptyEventsTitle}</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>{emptyEventsText}</Text>
          </View>
        ) : null}
        ListFooterComponent={usingLiveEvents && filteredEvents.length > 0 ? (
          statusNotice ? (
            <View style={[styles.statusNotice, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
              <Text style={[styles.statusNoticeText, { color: colors.destructive }]} accessibilityLiveRegion="polite">{statusNotice}</Text>
              <TouchableOpacity testID="events-pagination-retry" accessibilityRole="button" accessibilityLabel="Retry" accessibilityState={{ disabled: liveEventsQuery.isFetching, busy: liveEventsQuery.isFetching }} disabled={liveEventsQuery.isFetching} style={[styles.retryButton, { borderColor: colors.destructive }]} onPress={retryLiveEvents}>
                <Text style={[styles.retryText, { color: colors.destructive }]}>{liveEventsQuery.isFetching ? "Loading more events..." : "Retry"}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.listFooter}>
              <Text style={[styles.listFooterText, { color: colors.mutedForeground }]}>
                {isLoadingMoreEvents ? "Loading more events..." : hasMoreLiveEvents ? "Scroll for more events" : "All matching events loaded"}
              </Text>
            </View>
          )
        ) : null}
      />
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 8, zIndex: 10 },
  headerTitleWrap: { flex: 1, minWidth: 0, marginEnd: 12 },
  headerTitle: { fontSize: 22, lineHeight: 28, fontWeight: "700" as const },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerIconButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  list: { paddingBottom: 112 },
  searchContainer: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10 },
  searchBar: { flexDirection: "row", alignItems: "center", borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10, gap: 8, borderWidth: StyleSheet.hairlineWidth },
  searchInput: { flex: 1, minWidth: 0, fontSize: 16, minHeight: 48 },
  searchClearButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  statusCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 8, borderWidth: 1, padding: 13, flexDirection: "row", alignItems: "center", gap: 10 },
  statusIconWrap: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  statusContent: { flex: 1 },
  statusTitle: { fontSize: 13, fontWeight: "900" as const, marginBottom: 2 },
  statusSubtitle: { fontSize: 11, lineHeight: 15 },
  statusNotice: { marginHorizontal: 16, marginBottom: 12, borderRadius: 8, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  statusNoticeText: { fontSize: 12, fontWeight: "800" as const },
  retryButton: { minHeight: 48, minWidth: 80, alignSelf: "flex-start", justifyContent: "center", alignItems: "center", paddingHorizontal: 14, borderRadius: 8, borderWidth: 1 },
  retryText: { fontSize: 14, fontWeight: "700" as const },
  filtersScroller: { flexGrow: 0, flexShrink: 0, height: 60, maxHeight: 60 },
  filtersRow: { paddingHorizontal: 16, paddingVertical: 8, gap: 7, alignItems: "center" },
  filterChip: { height: 44, borderRadius: 999, paddingHorizontal: 14, borderWidth: 1, justifyContent: "center", alignItems: "center", flexShrink: 0 },
  filterChipText: { fontSize: 12, fontWeight: "800" as const },
  featuredSection: { paddingHorizontal: 16, marginBottom: 16 },
  featuredCard: { borderRadius: 8, overflow: "hidden", minHeight: 266 },
  featuredOpenArea: { minHeight: 240, paddingTop: 14 },
  featuredImage: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, width: "100%", height: "100%" },
  featuredGradient: { ...StyleSheet.absoluteFill },
  featuredTopBadges: { marginHorizontal: 14, flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "space-between" },
  featuredBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1 },
  featuredBadgeText: { fontSize: 11, fontWeight: "800" as const },
  featuredPriceBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  featuredPriceText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" as const },
  featuredContent: { padding: 16, paddingTop: 28 },
  featuredTitle: { color: "#FFFFFF", fontSize: 22, lineHeight: 26, fontWeight: "900" as const },
  featuredDescription: { color: "rgba(255,255,255,0.72)", fontSize: 12, lineHeight: 17, marginTop: 5 },
  featuredMeta: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", rowGap: 8, marginTop: 9 },
  featuredMetaItem: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 },
  featuredMetaText: { color: "rgba(255,255,255,0.78)", fontSize: 12, fontWeight: "700" as const },
  featuredMetaDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.45)", marginHorizontal: 8 },
  featuredBottom: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12 },
  organizerRow: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  organizerAvatar: { width: 34, height: 34, borderRadius: 17 },
  organizerName: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" as const },
  organizerVerified: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2 },
  organizerLabel: { color: "rgba(255,255,255,0.65)", fontSize: 10, fontWeight: "700" as const },
  featuredRsvpBtn: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 8, paddingHorizontal: 18, paddingVertical: 10 },
  featuredRsvpFloating: { alignSelf: "flex-end", margin: 12 },
  featuredRsvpText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" as const },
  sectionHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, marginBottom: 10 },
  sectionTitle: { fontSize: 17, fontWeight: "900" as const },
  sectionCount: { fontSize: 13, fontWeight: "900" as const },
  eventCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 8, borderWidth: 1, overflow: "hidden" },
  eventCoverSmall: { width: "100%", height: 118 },
  eventBody: { padding: 13 },
  eventTextLink: { minHeight: 44, justifyContent: "center" },
  eventTopRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  eventDatePill: { alignItems: "center", borderRadius: 12, paddingHorizontal: 9, paddingVertical: 7, minWidth: 46 },
  eventDateMonth: { fontSize: 10, fontWeight: "800" as const, textTransform: "uppercase" as const },
  eventDateDay: { fontSize: 18, fontWeight: "900" as const },
  eventInfo: { flex: 1 },
  eventTitle: { fontSize: 15, fontWeight: "900" as const },
  eventDetailRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 5 },
  eventDetailText: { fontSize: 11, fontWeight: "700" as const },
  eventDetailDot: { width: 3, height: 3, borderRadius: 2, marginHorizontal: 2 },
  eventDescription: { fontSize: 12, lineHeight: 17, marginTop: 10 },
  eventFooter: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 },
  eventFooterLeft: { flex: 1 },
  attendeeBar: { height: 4, borderRadius: 2, overflow: "hidden" },
  attendeeFill: { height: "100%", borderRadius: 2 },
  attendeeRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 5 },
  attendeeText: { fontSize: 11, fontWeight: "700" as const },
  rsvpBtn: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 3, borderRadius: 8, paddingHorizontal: 13, paddingVertical: 10 },
  rsvpText: { fontSize: 12, fontWeight: "900" as const },
  disabledAction: { opacity: 0.55 },
  emptyState: { alignItems: "center", paddingTop: 60, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: "800" as const, marginTop: 16 },
  emptySubtitle: { fontSize: 14, textAlign: "center" as const, marginTop: 6 },
  listFooter: { alignItems: "center", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 18 },
  listFooterText: { fontSize: 12, fontWeight: "700" as const },
});
