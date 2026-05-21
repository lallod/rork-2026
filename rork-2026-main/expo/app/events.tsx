import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ScrollView, TextInput, Platform } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BadgeCheck, Calendar, Check, ChevronRight, Clock, Database, MapPin, Plus, Search, ShieldCheck, Sparkles, Star, Ticket, Users, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { mockEvents, Event } from "@/mocks/events";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { fetchLiveEvents, rsvpLiveEvent } from "@/lib/api/events";
import { queryKeys } from "@/lib/api/queryKeys";
import { useAppData } from "@/contexts/AppDataContext";
import { toLiveUserId } from "@/lib/api/userIds";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalEventRsvp, saveLocalEventRsvp } from "@/lib/events/localRsvps";

const BASE_CATEGORY_FILTERS = ["All", "Cultural", "Film", "Food", "Music", "Art", "Community"];

function HeaderContent() {
  const { colors } = useTheme();
  return (
    <>
      <AppBrandBadge />
      <View style={styles.headerTitleWrap}>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Events</Text>
        <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>Meet people around real plans</Text>
      </View>
      <View style={styles.headerActions}>
        <TouchableOpacity style={[styles.headerIconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} accessibilityLabel="Search events" onPress={() => router.push({ pathname: "/search", params: { filter: "events" } })}>
          <Search size={18} color={colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity testID="events-create-event" style={[styles.headerIconButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} accessibilityLabel="Create event" onPress={() => router.push("/create-event")}>
          <Plus size={18} color={colors.primaryButtonText} />
        </TouchableOpacity>
      </View>
    </>
  );
}

function EventCard({ item, onToggleRsvp }: { item: Event; onToggleRsvp: (id: string) => void }) {
  const { colors } = useTheme();
  const fillPercent = Math.min((item.attendees / item.maxAttendees) * 100, 100);

  return (
    <TouchableOpacity testID={`event-card-${item.id}`} style={[styles.eventCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.84} onPress={() => router.push({ pathname: "/event-detail", params: { eventId: item.id } })}>
      <Image source={{ uri: item.cover }} style={[styles.eventCoverSmall, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
      <View style={styles.eventBody}>
        <View style={styles.eventTopRow}>
          <View style={[styles.eventDatePill, { backgroundColor: colors.accent + "14" }]}>
            <Text style={[styles.eventDateMonth, { color: colors.accent }]}>{item.date.split(" ")[0]}</Text>
            <Text style={[styles.eventDateDay, { color: colors.foreground }]}>{item.date.split(" ")[1]?.replace(",", "")}</Text>
          </View>
          <View style={styles.eventInfo}>
            <Text style={[styles.eventTitle, { color: colors.foreground }]} numberOfLines={1}>{item.title}</Text>
            <View style={styles.eventDetailRow}>
              <Clock size={11} color={colors.mutedForeground} />
              <Text style={[styles.eventDetailText, { color: colors.mutedForeground }]}>{item.time}</Text>
              <View style={[styles.eventDetailDot, { backgroundColor: colors.mutedForeground }]} />
              <MapPin size={11} color={colors.mutedForeground} />
              <Text style={[styles.eventDetailText, { color: colors.mutedForeground }]} numberOfLines={1}>{item.city}</Text>
            </View>
          </View>
        </View>
        <Text style={[styles.eventDescription, { color: colors.textSecondary }]} numberOfLines={2}>{item.description}</Text>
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
          <TouchableOpacity testID={`event-rsvp-${item.id}`} style={[styles.rsvpBtn, { backgroundColor: colors.primary }, item.isRsvp && { backgroundColor: colors.success + "18", borderColor: colors.success + "33", borderWidth: 1 }]} onPress={(event) => { event.stopPropagation(); onToggleRsvp(item.id); }} activeOpacity={0.75}>
            {item.isRsvp ? <Check size={14} color={colors.success} /> : <ChevronRight size={14} color={colors.primaryButtonText} />}
            <Text style={[styles.rsvpText, { color: item.isRsvp ? colors.success : colors.primaryButtonText }]}>{item.isRsvp ? "Going" : "RSVP"}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </TouchableOpacity>
  );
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

export default function EventsScreen() {
  const { colors } = useTheme();
  const { isAdmin, dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const queryClient = useQueryClient();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const insets = useSafeAreaInsets();
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [events, setEvents] = useState<Event[]>(mockEvents);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const usingLiveEvents = dataSourceMode === "live";
  const localDraftEventsQuery = useQuery<Event[]>({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const liveEventsQuery = useQuery({
    queryKey: queryKeys.events.live,
    queryFn: () => fetchLiveEvents(liveCurrentUserId),
    enabled: usingLiveEvents,
    staleTime: 30_000,
    retry: 1,
  });
  const sourceEvents = useMemo(
    () => usingLiveEvents ? (liveEventsQuery.data ?? []) : [...(localDraftEventsQuery.data ?? []), ...mockEvents],
    [liveEventsQuery.data, localDraftEventsQuery.data, usingLiveEvents],
  );
  const sourceEventIdsKey = useMemo(() => sourceEvents.map((event) => event.id).join("|"), [sourceEvents]);
  const localRsvpsQuery = useQuery({
    queryKey: queryKeys.events.localRsvps(liveCurrentUserId, sourceEventIdsKey),
    queryFn: async () => {
      const rsvpEntries = await Promise.all(sourceEvents.map(async (event) => {
        const value = await fetchLocalEventRsvp(liveCurrentUserId, event.id);
        return [event.id, value] as const;
      }));
      return rsvpEntries.reduce<Record<string, boolean>>((result, [eventId, value]) => {
        if (typeof value === "boolean") {
          result[eventId] = value;
        }
        return result;
      }, {});
    },
    enabled: !usingLiveEvents && sourceEvents.length > 0,
    refetchOnMount: "always",
  });

  useEffect(() => {
    setEvents(usingLiveEvents ? sourceEvents : applyLocalRsvpOverrides(sourceEvents, localRsvpsQuery.data));
  }, [localRsvpsQuery.data, sourceEvents, usingLiveEvents]);

  const categoryFilters = useMemo(() => {
    const eventCategories = events.map((event) => event.category).filter((category) => category.trim().length > 0);
    return Array.from(new Set([...BASE_CATEGORY_FILTERS, ...eventCategories]));
  }, [events]);

  useEffect(() => {
    if (!categoryFilters.includes(selectedCategory)) {
      setSelectedCategory("All");
    }
  }, [categoryFilters, selectedCategory]);

  const filteredEvents = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return events.filter((event) => {
      const matchesCategory = selectedCategory === "All" || event.category === selectedCategory;
      const matchesQuery = !normalizedQuery
        || event.title.toLowerCase().includes(normalizedQuery)
        || event.city.toLowerCase().includes(normalizedQuery)
        || event.location.toLowerCase().includes(normalizedQuery)
        || event.category.toLowerCase().includes(normalizedQuery);
      return matchesCategory && matchesQuery;
    });
  }, [events, searchQuery, selectedCategory]);

  const featuredEvent = filteredEvents[0];
  const regularEvents = filteredEvents.slice(1);
  const eventsSectionTitle = featuredEvent
    ? selectedCategory === "All" ? "More Events" : `More ${selectedCategory} Events`
    : selectedCategory === "All" ? "Upcoming Events" : `${selectedCategory} Events`;

  const toggleRsvp = useCallback((eventId: string) => {
    const currentEvent = events.find((event) => event.id === eventId);
    if (!currentEvent) return;

    const nextIsRsvp = !currentEvent.isRsvp;
    setEvents((prev) => prev.map((event) => event.id === eventId ? { ...event, isRsvp: nextIsRsvp, attendees: nextIsRsvp ? event.attendees + 1 : Math.max(0, event.attendees - 1) } : event));

    if (usingLiveEvents) {
      void rsvpLiveEvent(eventId, nextIsRsvp, liveCurrentUserId).catch(() => {
        setStatusNotice("Live RSVP failed. Demo state restored.");
        setEvents((prev) => prev.map((event) => event.id === eventId ? currentEvent : event));
      });
      return;
    }

    void saveLocalEventRsvp(liveCurrentUserId, eventId, nextIsRsvp)
      .then(() => {
        queryClient.setQueryData<Record<string, boolean>>(
          queryKeys.events.localRsvps(liveCurrentUserId, sourceEventIdsKey),
          (previous = {}) => ({ ...previous, [eventId]: nextIsRsvp }),
        );
      })
      .catch(() => {
        setStatusNotice("Could not save RSVP locally.");
        setEvents((prev) => prev.map((event) => event.id === eventId ? currentEvent : event));
      });
  }, [events, liveCurrentUserId, queryClient, sourceEventIdsKey, usingLiveEvents]);

  const renderEvent = useCallback(({ item }: { item: Event }) => (
    <EventCard item={item} onToggleRsvp={toggleRsvp} />
  ), [toggleRsvp]);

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
        data={regularEvents}
        keyExtractor={(item) => item.id}
        renderItem={renderEvent}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View>
            <View style={styles.searchContainer}>
              <View style={[styles.searchBar, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <Search size={17} color={colors.mutedForeground} />
                <TextInput style={[styles.searchInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]} placeholder="Search events, city or category..." placeholderTextColor={colors.mutedForeground} value={searchQuery} onChangeText={setSearchQuery} />
                {searchQuery.length > 0 && <TouchableOpacity accessibilityLabel="Clear event search" onPress={() => setSearchQuery("")} activeOpacity={0.6}><X size={17} color={colors.mutedForeground} /></TouchableOpacity>}
              </View>
            </View>

            {isAdmin && (
              <TouchableOpacity testID="events-admin-status" style={[styles.statusCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={() => router.push("/admin-dashboard")}>
                <View style={[styles.statusIconWrap, { backgroundColor: (dataSourceMode === "live" ? colors.success : colors.warning) + "18" }]}>
                  {dataSourceMode === "live" ? <ShieldCheck size={16} color={colors.success} /> : <Sparkles size={16} color={colors.warning} />}
                </View>
                <View style={styles.statusContent}>
                  <Text style={[styles.statusTitle, { color: colors.foreground }]}>{dataSourceMode === "live" ? "Events are using live sync" : "Events run on demo data"}</Text>
                  <Text style={[styles.statusSubtitle, { color: colors.mutedForeground }]}>{liveEventsQuery.isError ? "Live events failed. Check the API connection." : liveEventsQuery.isLoading ? "Checking live event connection..." : "RSVP, capacity and publishing have API hooks ready."}</Text>
                </View>
                <Database size={16} color={dataSourceMode === "live" ? colors.success : colors.warning} />
              </TouchableOpacity>
            )}

            {statusNotice && (
              <View style={[styles.statusNotice, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
                <Text style={[styles.statusNoticeText, { color: colors.destructive }]}>{statusNotice}</Text>
              </View>
            )}

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtersRow}>
              {categoryFilters.map((category) => (
                <TouchableOpacity key={category} style={[styles.filterChip, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedCategory === category && { backgroundColor: colors.primary, borderColor: colors.primary }]} onPress={() => setSelectedCategory(category)} activeOpacity={0.75}>
                  <Text style={[styles.filterChipText, { color: selectedCategory === category ? colors.primaryButtonText : colors.foreground }]}>{category}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {featuredEvent && (
              <View style={styles.featuredSection}>
                <TouchableOpacity testID={`event-featured-card-${featuredEvent.id}`} style={styles.featuredCard} activeOpacity={0.86} onPress={() => router.push({ pathname: "/event-detail", params: { eventId: featuredEvent.id } })}>
                  <Image source={{ uri: featuredEvent.cover }} style={[styles.featuredImage, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
                  <LinearGradient colors={["transparent", "rgba(23,15,33,0.34)", "rgba(23,15,33,0.96)"]} locations={[0, 0.42, 1]} style={styles.featuredGradient} />
                  <View style={styles.featuredTopBadges}>
                    <View style={[styles.featuredBadge, { backgroundColor: colors.warning + "33", borderColor: colors.warning + "4D" }]}>
                      <Star size={11} color={colors.warning} fill={colors.warning} />
                      <Text style={[styles.featuredBadgeText, { color: colors.warning }]}>Featured</Text>
                    </View>
                    <View style={[styles.featuredPriceBadge, { backgroundColor: featuredEvent.price === "Free" ? colors.success + "E6" : colors.primary + "E6" }]}>
                      <Ticket size={11} color="#FFFFFF" />
                      <Text style={styles.featuredPriceText}>{featuredEvent.price}</Text>
                    </View>
                  </View>
                  <View style={styles.featuredContent}>
                    <Text style={styles.featuredTitle} numberOfLines={2}>{featuredEvent.title}</Text>
                    <Text style={styles.featuredDescription} numberOfLines={2}>{featuredEvent.description}</Text>
                    <View style={styles.featuredMeta}>
                      <View style={styles.featuredMetaItem}><Calendar size={13} color={colors.accent} /><Text style={styles.featuredMetaText}>{featuredEvent.date}</Text></View>
                      <View style={styles.featuredMetaDot} />
                      <View style={styles.featuredMetaItem}><MapPin size={13} color={colors.accent} /><Text style={styles.featuredMetaText}>{featuredEvent.city}</Text></View>
                    </View>
                    <View style={styles.featuredBottom}>
                      <View style={styles.organizerRow}>
                        <Image source={{ uri: featuredEvent.organizerAvatar }} style={styles.organizerAvatar} contentFit="cover" />
                        <View>
                          <Text style={styles.organizerName}>{featuredEvent.organizer}</Text>
                          <View style={styles.organizerVerified}><BadgeCheck size={11} color={colors.info} /><Text style={styles.organizerLabel}>Organizer</Text></View>
                        </View>
                      </View>
                      <TouchableOpacity testID={`event-featured-rsvp-${featuredEvent.id}`} style={[styles.featuredRsvpBtn, { backgroundColor: colors.primary }, featuredEvent.isRsvp && { backgroundColor: colors.success + "26", borderWidth: 1, borderColor: colors.success + "4D" }]} onPress={(event) => { event.stopPropagation(); toggleRsvp(featuredEvent.id); }} activeOpacity={0.75}>
                        {featuredEvent.isRsvp && <Check size={14} color={colors.success} />}
                        <Text style={[styles.featuredRsvpText, featuredEvent.isRsvp && { color: colors.success }]}>{featuredEvent.isRsvp ? "Going" : "RSVP"}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </TouchableOpacity>
              </View>
            )}

            {regularEvents.length > 0 ? (
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{eventsSectionTitle}</Text>
                <Text style={[styles.sectionCount, { color: colors.primary }]}>{regularEvents.length}</Text>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={filteredEvents.length === 0 ? (
          <View style={styles.emptyState}>
            <Calendar size={40} color={colors.border} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{liveEventsQuery.isLoading ? "Loading events..." : liveEventsQuery.isError ? "Could not load events" : "No events found"}</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>{liveEventsQuery.isError ? "Check that the API is running, then try again." : "Try another category or city."}</Text>
          </View>
        ) : null}
      />
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 8, zIndex: 10 },
  headerTitleWrap: { flex: 1, alignItems: "center", marginHorizontal: 12 },
  headerTitle: { fontSize: 17, fontWeight: "900" as const },
  headerSubtitle: { fontSize: 11, fontWeight: "700" as const, marginTop: 1 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerIconButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  list: { paddingBottom: 112 },
  searchContainer: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10 },
  searchBar: { flexDirection: "row", alignItems: "center", borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, gap: 8, borderWidth: StyleSheet.hairlineWidth },
  searchInput: { flex: 1, fontSize: 14 },
  statusCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 18, borderWidth: 1, padding: 13, flexDirection: "row", alignItems: "center", gap: 10 },
  statusIconWrap: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  statusContent: { flex: 1 },
  statusTitle: { fontSize: 13, fontWeight: "900" as const, marginBottom: 2 },
  statusSubtitle: { fontSize: 11, lineHeight: 15 },
  statusNotice: { marginHorizontal: 16, marginBottom: 12, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  statusNoticeText: { fontSize: 12, fontWeight: "800" as const },
  filtersRow: { paddingHorizontal: 16, gap: 7, paddingBottom: 12 },
  filterChip: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1 },
  filterChipText: { fontSize: 12, fontWeight: "800" as const },
  featuredSection: { paddingHorizontal: 16, marginBottom: 16 },
  featuredCard: { borderRadius: 22, overflow: "hidden", height: 266 },
  featuredImage: { width: "100%", height: "100%" },
  featuredGradient: { ...StyleSheet.absoluteFillObject },
  featuredTopBadges: { position: "absolute", top: 14, left: 14, right: 14, flexDirection: "row", justifyContent: "space-between" },
  featuredBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1 },
  featuredBadgeText: { fontSize: 11, fontWeight: "800" as const },
  featuredPriceBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  featuredPriceText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" as const },
  featuredContent: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 16 },
  featuredTitle: { color: "#FFFFFF", fontSize: 22, lineHeight: 26, fontWeight: "900" as const },
  featuredDescription: { color: "rgba(255,255,255,0.72)", fontSize: 12, lineHeight: 17, marginTop: 5 },
  featuredMeta: { flexDirection: "row", alignItems: "center", marginTop: 9 },
  featuredMetaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  featuredMetaText: { color: "rgba(255,255,255,0.78)", fontSize: 12, fontWeight: "700" as const },
  featuredMetaDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.45)", marginHorizontal: 8 },
  featuredBottom: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12 },
  organizerRow: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  organizerAvatar: { width: 34, height: 34, borderRadius: 17 },
  organizerName: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" as const },
  organizerVerified: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2 },
  organizerLabel: { color: "rgba(255,255,255,0.65)", fontSize: 10, fontWeight: "700" as const },
  featuredRsvpBtn: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 18, paddingHorizontal: 17, paddingVertical: 9 },
  featuredRsvpText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" as const },
  sectionHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, marginBottom: 10 },
  sectionTitle: { fontSize: 17, fontWeight: "900" as const },
  sectionCount: { fontSize: 13, fontWeight: "900" as const },
  eventCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 20, borderWidth: 1, overflow: "hidden" },
  eventCoverSmall: { width: "100%", height: 118 },
  eventBody: { padding: 13 },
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
  rsvpBtn: { flexDirection: "row", alignItems: "center", gap: 3, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  rsvpText: { fontSize: 12, fontWeight: "900" as const },
  emptyState: { alignItems: "center", paddingTop: 60, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: "800" as const, marginTop: 16 },
  emptySubtitle: { fontSize: 14, textAlign: "center" as const, marginTop: 6 },
});
