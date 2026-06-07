import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Platform } from "react-native";
import * as Haptics from "@/lib/ui/haptics";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar, MapPin, Users, DollarSign, CheckCircle2, AlertTriangle, Filter, Eye, EyeOff } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { mockEvents, type Event } from "@/mocks/events";
import AdminLockedView from "@/components/AdminLockedView";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { updateLiveEventPublishState } from "@/lib/api/admin";
import { fetchLiveAdminEvents } from "@/lib/api/events";
import { queryKeys } from "@/lib/api/queryKeys";
import { fetchLocalEvents, fetchLocalEventsForWrite, saveLocalEvents } from "@/lib/events/localEvents";
import {
  fetchLocalEventAdminState,
  updateLocalEventAdminState,
  type LocalEventAdminState,
} from "@/lib/events/localEventAdminState";

type EventFilter = "all" | "rsvp" | "free" | "paid" | "near_full";

function uniqueEvents(events: Event[]) {
  const seen = new Set<string>();
  return events.filter((event) => {
    if (seen.has(event.id)) {
      return false;
    }
    seen.add(event.id);
    return true;
  });
}

export default function AdminEventsScreen() {
  const { colors } = useTheme();
  const { isAdmin, dataSourceMode, hasLoadedStoredAccess } = useAppAccess();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<EventFilter>("all");
  const [publishState, setPublishState] = useState<Record<string, "published" | "hidden">>({});
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [pendingActionKeys, setPendingActionKeys] = useState<Set<string>>(() => new Set());
  const isLiveMode = dataSourceMode === "live";
  const liveEventsQuery = useQuery({
    queryKey: queryKeys.events.live,
    queryFn: fetchLiveAdminEvents,
    enabled: isLiveMode && isAdmin,
    staleTime: 30_000,
    retry: 1,
  });
  const localEventsQuery = useQuery({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    enabled: !isLiveMode && isAdmin,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const localEventAdminStateQuery = useQuery({
    queryKey: queryKeys.events.localAdminState,
    queryFn: fetchLocalEventAdminState,
    enabled: !isLiveMode && isAdmin,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const effectivePublishState = useMemo(() => {
    const persistedState = localEventAdminStateQuery.data ?? {};
    const nextState = Object.entries(persistedState).reduce<Record<string, "published" | "hidden">>((merged, [eventId, item]) => {
      if (item.status === "published" || item.status === "hidden") {
        merged[eventId] = item.status;
      }
      return merged;
    }, {});
    return { ...nextState, ...publishState };
  }, [localEventAdminStateQuery.data, publishState]);

  const events = useMemo(() => {
    if (isLiveMode) return liveEventsQuery.data ?? [];
    return uniqueEvents([...(localEventsQuery.data ?? []), ...mockEvents]).map((event) => {
      const localStatus = effectivePublishState[event.id];
      return localStatus ? { ...event, status: localStatus } : event;
    });
  }, [effectivePublishState, isLiveMode, liveEventsQuery.data, localEventsQuery.data]);

  const filtered = useMemo(() => {
    return events.filter((e) => {
      if (filter === "rsvp") return e.isRsvp;
      if (filter === "free") return e.price === "Free";
      if (filter === "paid") return e.price !== "Free";
      if (filter === "near_full") return e.attendees / e.maxAttendees > 0.7;
      return true;
    });
  }, [events, filter]);

  const totalAttendees = useMemo(() => events.reduce((acc, e) => acc + e.attendees, 0), [events]);
  const paidCount = useMemo(() => events.filter((e) => e.price !== "Free").length, [events]);

  const triggerHaptic = () => {
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const handleAction = async (eventId: string, action: string) => {
    const actionKey = `${eventId}:${action}`;
    if (pendingActionKeys.has(actionKey)) return;
    setPendingActionKeys((previous) => new Set(previous).add(actionKey));
    triggerHaptic();
    const nextState: "published" | "hidden" = action === "hide" ? "hidden" : "published";
    const previousState = publishState[eventId];
    setPublishState((prev) => ({ ...prev, [eventId]: nextState }));
    setActionNotice(`Event ${eventId} marked ${nextState}`);
    if (!isLiveMode && (action === "publish" || action === "hide")) {
      const visibleLocalEvents = localEventsQuery.data ?? [];
      const localEvents = await fetchLocalEventsForWrite().catch(() => visibleLocalEvents);
      const localEvent = localEvents.find((event) => event.id === eventId);
      if (!localEvent) {
        void updateLocalEventAdminState(eventId, nextState).then((nextAdminState) => {
          queryClient.setQueryData<LocalEventAdminState>(queryKeys.events.localAdminState, nextAdminState);
          setActionNotice(`Event ${eventId} saved ${nextState}`);
        }).catch(() => {
          setPublishState((prev) => {
            const next = { ...prev };
            if (previousState) {
              next[eventId] = previousState;
            } else {
              delete next[eventId];
            }
            return next;
          });
          setActionNotice(`Local event update failed for ${eventId}`);
        }).finally(() => {
          setPendingActionKeys((previous) => {
            const next = new Set(previous);
            next.delete(actionKey);
            return next;
          });
        });
        return;
      }

      const nextLocalEvents = localEvents.map((event) => (
        event.id === eventId ? { ...event, status: nextState } : event
      ));
      const nextVisibleLocalEvents = visibleLocalEvents.map((event) => (
        event.id === eventId ? { ...event, status: nextState } : event
      ));
      queryClient.setQueryData(queryKeys.events.localDrafts, nextVisibleLocalEvents);
      void saveLocalEvents(nextLocalEvents).catch(() => {
        queryClient.setQueryData(queryKeys.events.localDrafts, visibleLocalEvents);
        setPublishState((prev) => {
          const next = { ...prev };
          if (previousState) {
            next[eventId] = previousState;
          } else {
            delete next[eventId];
          }
          return next;
        });
        setActionNotice(`Local event update failed for ${eventId}`);
      }).finally(() => {
        setPendingActionKeys((previous) => {
          const next = new Set(previous);
          next.delete(actionKey);
          return next;
        });
      });
      return;
    }
    if (dataSourceMode === "live" && (action === "publish" || action === "hide")) {
      void updateLiveEventPublishState(eventId, action).then((updatedEvent) => {
        queryClient.setQueryData(queryKeys.events.detail(updatedEvent.id), updatedEvent);
        void queryClient.invalidateQueries({ queryKey: queryKeys.events.live });
        void queryClient.invalidateQueries({ queryKey: queryKeys.events.detail(updatedEvent.id) });
        setPublishState((prev) => ({ ...prev, [eventId]: nextState }));
      }).catch(() => {
        setPublishState((prev) => {
          const next = { ...prev };
          if (previousState) {
            next[eventId] = previousState;
          } else {
            delete next[eventId];
          }
          return next;
        });
        setActionNotice(`Event update failed for ${eventId}`);
      }).finally(() => {
        setPendingActionKeys((previous) => {
          const next = new Set(previous);
          next.delete(actionKey);
          return next;
        });
      });
      return;
    }

    setPendingActionKeys((previous) => {
      const next = new Set(previous);
      next.delete(actionKey);
      return next;
    });
  };

  const filters: { id: EventFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "rsvp", label: "RSVP'd" },
    { id: "free", label: "Free" },
    { id: "paid", label: "Paid" },
    { id: "near_full", label: "Near full" },
  ];

  if (!hasLoadedStoredAccess) return <AdminLockedView loading title="Checking admin access" subtitle="Loading saved access before opening admin tools." />;
  if (!isAdmin) return <AdminLockedView />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
        <View style={styles.brandRow}>
          <AppBrandBadge />
        </View>
      <View style={styles.statsRow}>
        <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>{events.length}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Events</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>{totalAttendees.toLocaleString()}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Attendees</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.statValue, { color: colors.foreground }]}>{paidCount}</Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Paid</Text>
        </View>
      </View>

      <View style={styles.filterRow}>
        <Filter size={14} color={colors.mutedForeground} />
        {filters.map((f) => {
          const active = filter === f.id;
          return (
            <TouchableOpacity
              key={f.id}
              testID={`admin-events-filter-${f.id}`}
              accessibilityRole="radio"
              accessibilityLabel={`Filter admin events by ${f.label}`}
              accessibilityState={{ checked: active }}
              aria-checked={active}
              onPress={() => { triggerHaptic(); setFilter(f.id); }}
              style={[styles.filterChip, { backgroundColor: active ? colors.primary : colors.card, borderColor: active ? colors.primary : colors.cardBorder }]}
              activeOpacity={0.7}
            >
              <Text style={[styles.filterChipText, { color: active ? colors.primaryButtonText : colors.foreground }]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {actionNotice && (
        <View style={[styles.noticeCard, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
          <Text style={[styles.noticeText, { color: colors.primary }]}>{actionNotice}</Text>
        </View>
      )}

      {isLiveMode && liveEventsQuery.isLoading && (
        <View style={[styles.noticeCard, { backgroundColor: colors.info + "12", borderColor: colors.info + "33" }]}>
          <Text style={[styles.noticeText, { color: colors.info }]}>Loading events...</Text>
        </View>
      )}

      <View style={styles.list}>
        {filtered.map((event) => {
          const fillRatio = event.attendees / event.maxAttendees;
          const fillPct = Math.round(fillRatio * 100);
          const fillColor = fillRatio > 0.85 ? colors.destructive : fillRatio > 0.6 ? colors.warning : colors.success;
          const displayStatus = effectivePublishState[event.id] ?? (event.status === "published" || event.status === "hidden" ? event.status : undefined);
            const isPublished = displayStatus === "published";
            const isHidden = displayStatus === "hidden";
            const isPublishPending = pendingActionKeys.has(`${event.id}:publish`);
            const isHidePending = pendingActionKeys.has(`${event.id}:hide`);
            const isEventActionPending = isPublishPending || isHidePending;
          return (
            <View key={event.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} testID={`admin-event-${event.id}`}>
              <Image source={{ uri: event.cover }} style={styles.cover} />
              <View style={styles.cardBody}>
                <View style={styles.titleRow}>
                  <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>{event.title}</Text>
                  {event.isRsvp ? (
                    <View style={[styles.pill, { backgroundColor: colors.success + "18" }]}>
                      <CheckCircle2 size={11} color={colors.success} />
                      <Text style={[styles.pillText, { color: colors.success }]}>Going</Text>
                    </View>
                  ) : null}
                </View>
                <View style={styles.metaRow}>
                  <View style={styles.metaItem}><Calendar size={12} color={colors.mutedForeground} /><Text style={[styles.metaText, { color: colors.mutedForeground }]}>{event.date} - {event.time}</Text></View>
                </View>
                <View style={styles.metaRow}>
                  <View style={styles.metaItem}><MapPin size={12} color={colors.mutedForeground} /><Text style={[styles.metaText, { color: colors.mutedForeground }]}>{event.location}, {event.city}</Text></View>
                </View>

                <View style={styles.capacityRow}>
                  <Users size={13} color={colors.mutedForeground} />
                  <Text style={[styles.capacityText, { color: colors.foreground }]}>{event.attendees}/{event.maxAttendees}</Text>
                  <View style={[styles.capacityBar, { backgroundColor: colors.secondary }]}>
                    <View style={[styles.capacityFill, { width: `${fillPct}%`, backgroundColor: fillColor }]} />
                  </View>
                  <Text style={[styles.capacityPct, { color: fillColor }]}>{fillPct}%</Text>
                </View>

                <View style={styles.priceRow}>
                  <View style={[styles.pricePill, { backgroundColor: event.price === "Free" ? colors.success + "18" : colors.accent + "18" }]}>
                    <DollarSign size={11} color={event.price === "Free" ? colors.success : colors.accent} />
                    <Text style={[styles.pillText, { color: event.price === "Free" ? colors.success : colors.accent }]}>{event.price}</Text>
                  </View>
                  {fillRatio > 0.85 && (
                    <View style={[styles.warnPill, { backgroundColor: colors.destructive + "14" }]}>
                      <AlertTriangle size={11} color={colors.destructive} />
                      <Text style={[styles.pillText, { color: colors.destructive }]}>Near full</Text>
                    </View>
                  )}
                  {displayStatus && (
                    <View style={[styles.warnPill, { backgroundColor: displayStatus === "published" ? colors.success + "18" : colors.destructive + "14" }]}>
                      <Text style={[styles.pillText, { color: displayStatus === "published" ? colors.success : colors.destructive }]}>{displayStatus}</Text>
                    </View>
                  )}
                  {!displayStatus && event.status && event.status !== "published" && (
                    <View style={[styles.warnPill, { backgroundColor: colors.destructive + "14" }]}>
                      <Text style={[styles.pillText, { color: colors.destructive }]}>{event.status}</Text>
                    </View>
                  )}
                </View>

                <View style={styles.actionRow}>
                  <TouchableOpacity
                    testID={`admin-event-publish-${event.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={isPublished ? `${event.title} is already published` : `Publish ${event.title}`}
                    accessibilityState={{ disabled: isPublished || isEventActionPending, busy: isPublishPending }}
                    aria-disabled={isPublished || isEventActionPending}
                    style={[styles.actionBtn, { backgroundColor: isPublished || isEventActionPending ? colors.secondary : colors.primary }, (isPublished || isEventActionPending) && styles.disabledActionBtn]}
                    activeOpacity={isPublished || isEventActionPending ? 1 : 0.7}
                    disabled={isPublished || isEventActionPending}
                    onPress={() => { void handleAction(event.id, "publish"); }}
                  >
                    <Eye size={13} color={isPublished || isEventActionPending ? colors.mutedForeground : colors.primaryButtonText} />
                    <Text style={[styles.actionText, { color: isPublished || isEventActionPending ? colors.mutedForeground : colors.primaryButtonText }]}>{isPublishPending ? "Saving..." : isPublished ? "Published" : "Publish"}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID={`admin-event-hide-${event.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={isHidden ? `${event.title} is already hidden` : `Hide ${event.title}`}
                    accessibilityState={{ disabled: isHidden || isEventActionPending, busy: isHidePending }}
                    aria-disabled={isHidden || isEventActionPending}
                    style={[styles.actionBtn, { backgroundColor: colors.secondary }, (isHidden || isEventActionPending) && styles.disabledActionBtn]}
                    activeOpacity={isHidden || isEventActionPending ? 1 : 0.7}
                    disabled={isHidden || isEventActionPending}
                    onPress={() => { void handleAction(event.id, "hide"); }}
                  >
                    <EyeOff size={13} color={isHidden || isEventActionPending ? colors.mutedForeground : colors.foreground} />
                    <Text style={[styles.actionText, { color: isHidden || isEventActionPending ? colors.mutedForeground : colors.foreground }]}>{isHidePending ? "Saving..." : isHidden ? "Hidden" : "Hide"}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          );
        })}
        {filtered.length === 0 && (
          <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{liveEventsQuery.isLoading ? "Loading events..." : liveEventsQuery.isError ? "Could not load events" : "No events match"}</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>{liveEventsQuery.isError ? "Connection unavailable. Try again in a moment." : "Try a different filter to see admin lanes."}</Text>
          </View>
        )}
      </View>
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 120, gap: 14 },
  brandRow: { alignItems: "center", marginBottom: -2 },
  statsRow: { flexDirection: "row", gap: 10 },
  statCard: { flex: 1, borderRadius: 18, borderWidth: 1, padding: 12 },
  statValue: { fontSize: 18, fontWeight: "800" as const, marginBottom: 4 },
  statLabel: { fontSize: 11, fontWeight: "600" as const },
  filterRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  filterChip: { minHeight: 36, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, justifyContent: "center" },
  filterChipText: { fontSize: 12, fontWeight: "700" as const },
  noticeCard: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "800" as const },
  list: { gap: 12 },
  card: { borderRadius: 20, borderWidth: 1, overflow: "hidden" },
  cover: { width: "100%", height: 120 },
  cardBody: { padding: 14, gap: 8 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: "700" as const },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  pillText: { fontSize: 11, fontWeight: "700" as const },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  metaText: { fontSize: 12 },
  capacityRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  capacityText: { fontSize: 12, fontWeight: "700" as const },
  capacityBar: { flex: 1, height: 6, borderRadius: 3, overflow: "hidden" },
  capacityFill: { height: "100%", borderRadius: 3 },
  capacityPct: { fontSize: 11, fontWeight: "700" as const, minWidth: 32, textAlign: "right" },
  priceRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  pricePill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  warnPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  actionRow: { flexDirection: "row", gap: 8, marginTop: 4 },
  actionBtn: { flex: 1, minHeight: 38, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 9, borderRadius: 12 },
  disabledActionBtn: { opacity: 0.58 },
  actionText: { fontSize: 12, fontWeight: "700" as const },
  empty: { borderRadius: 18, borderWidth: 1, padding: 18, alignItems: "center" },
  emptyTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 4 },
  emptySubtitle: { fontSize: 12, lineHeight: 17, textAlign: "center" },
});
