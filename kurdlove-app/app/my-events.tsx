import React, { useMemo } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Stack, router } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronRight, MapPin, Plus, Trash2, Users } from "lucide-react-native";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import Avatar from "@/components/Avatar";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useTheme } from "@/contexts/ThemeContext";
import { fetchLiveOwnEvents } from "@/lib/api/events";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import LocalEventFeedback from "@/components/LocalEventFeedback";
import { showAppAlert } from "@/lib/ui/alerts";
import { useEventRemoval } from "@/lib/events/useEventRemoval";
import type { Event } from "@/types/domain";
import { MemberTranslationField } from "@/components/translation/MemberTranslationField";
import { useMemberTranslation } from "@/contexts/MemberTranslationContext";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";

function uniqueEvents(events: Event[]) {
  const seen = new Set<string>();
  return events.filter((event) => {
    if (seen.has(event.id)) return false;
    seen.add(event.id);
    return true;
  });
}

function isOwnedEvent(event: Event, currentUserId: string, liveCurrentUserId: string) {
  return Boolean(event.organizerId)
    && (isSameLiveUserId(event.organizerId, currentUserId) || isSameLiveUserId(event.organizerId, liveCurrentUserId));
}

function MyEventCard({ event, canRemove, pending, onRemove, translation }: {
  event: Event; canRemove: boolean; pending: boolean; onRemove: (event: Event) => void;
  translation: { memberId: string; eligible: boolean; isAccessible: () => boolean };
}) {
  const { colors } = useTheme();
  const statusLabel = event.status === "pending" ? "Pending review" : event.status === "hidden" ? "Hidden" : event.status === "reported" ? "Reported" : "Active";
  const statusColor = event.status === "pending" ? colors.warning : event.status === "hidden" || event.status === "reported" ? colors.destructive : colors.primary;
  return (
    <View testID={`my-event-card-${event.id}`} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <Avatar uri={event.cover} name={event.title} style={[styles.cover, { backgroundColor: colors.secondary }]} />
      <View style={styles.cardBody}>
        <View style={styles.topRow}>
          <View style={styles.titleWrap}>
            <MemberTranslationField kind="event" id={event.id} parentId={event.organizerId} field="title" original={event.title} {...translation} compact>
              {(text) => <Text translate={false} style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>{text}</Text>}
            </MemberTranslationField>
            <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={1}>{event.category} - {event.date} - {event.time}</Text>
          </View>
          <ChevronRight size={18} color={colors.mutedForeground} />
        </View>

        <View style={styles.infoRow}>
          <View style={styles.infoItem}>
            <MapPin size={13} color={colors.destructive} />
            <Text style={[styles.infoText, { color: colors.textSecondary }]} numberOfLines={1}>{event.city || event.location}</Text>
          </View>
          <View style={styles.infoItem}>
            <Users size={13} color={colors.primary} />
            <Text style={[styles.infoText, { color: colors.textSecondary }]}>{event.attendees}/{event.maxAttendees}</Text>
          </View>
        </View>

        <View style={[styles.statusPill, { backgroundColor: statusColor + "14" }]}>
          <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
        </View>

        <View style={styles.actionRow}>
          <TouchableOpacity
            testID={`my-event-open-${event.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Open event ${event.title}`}
            style={[styles.secondaryAction, { backgroundColor: colors.secondary }]}
            activeOpacity={0.78}
            onPress={() => router.push({ pathname: "/event-detail", params: { eventId: event.id } })}
          >
            <Text style={[styles.secondaryActionText, { color: colors.primary }]}>View event</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID={`my-event-remove-${event.id}`}
            accessibilityRole="button"
            accessibilityLabel={pending ? "Please wait" : canRemove ? `Remove event ${event.title}` : "Event removal is unavailable"}
            accessibilityState={{ disabled: !canRemove, busy: pending }}
            aria-busy={pending}
            aria-disabled={!canRemove}
            style={[styles.removeAction, { backgroundColor: colors.destructive + "12" }, !canRemove && styles.disabledAction]}
            activeOpacity={canRemove ? 0.78 : 1}
            disabled={!canRemove}
            onPress={() => onRemove(event)}
          >
            {pending ? <ActivityIndicator color={colors.destructive} accessibilityLabel="Please wait" /> : <Trash2 size={14} color={colors.destructive} />}
            <Text style={[styles.removeActionText, { color: colors.destructive }]}>Remove</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

export default function MyEventsScreen() {
  const { topInset } = useMobileLayout();
  const { colors } = useTheme();
  const { dataSourceMode, authUserId } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const eventsFocused = useIsFocused();
  const translationRuntime = useMemberTranslation();
  const translationScope = JSON.stringify([authUserId, dataSourceMode, liveCurrentUserId, eventsFocused]);
  const translationAccount = useSettingsAccount(liveCurrentUserId, translationScope);
  const localEventsQuery = useQuery<Event[]>({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    enabled: !isLiveMode,
    retry: false,
    refetchOnMount: "always",
  });
  const liveEventsQuery = useQuery<Event[]>({
    queryKey: queryKeys.events.own(liveCurrentUserId),
    queryFn: () => fetchLiveOwnEvents(liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const eventRemoval = useEventRemoval(liveCurrentUserId, isLiveMode, !isCurrentUserLoading && !isCurrentUserError && (isLiveMode || localEventsQuery.isSuccess), JSON.stringify([authUserId, dataSourceMode]));
  const ownedEvents = useMemo(() => {
    const source = isLiveMode ? (liveEventsQuery.data ?? []) : uniqueEvents(localEventsQuery.data ?? []);
    return source.filter((event) => isOwnedEvent(event, currentUser.id, liveCurrentUserId) && !eventRemoval.isRemoved(event.id));
  }, [currentUser.id, isLiveMode, liveCurrentUserId, liveEventsQuery.data, localEventsQuery.data, eventRemoval]);
  const isEventTranslationAccessible = (event: Event) => Boolean(translationRuntime) && isLiveMode && eventsFocused
    && translationAccount.isCurrent() && !isCurrentUserLoading && !isCurrentUserError && isSameLiveUserId(authUserId, liveCurrentUserId)
    && liveEventsQuery.isSuccess && !liveEventsQuery.isFetching && !eventRemoval.isPending(event.id) && !eventRemoval.isRemoved(event.id)
    && !event.isSynthetic && event.status === "published" && isSameLiveUserId(event.organizerId, liveCurrentUserId)
    && ownedEvents.includes(event) && (liveEventsQuery.data ?? []).includes(event);

  const handleRemoveEvent = (event: Event) => {
    eventRemoval.request(event, () => showAppAlert("Event removed", isLiveMode ? `${event.title} was removed from your events.` : `${event.title} was removed from your local events.`));
  };

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  const isLoading = isLiveMode ? liveEventsQuery.isLoading : localEventsQuery.isLoading;
  const isError = isLiveMode ? liveEventsQuery.isError : localEventsQuery.isError;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: topInset + 18 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <AppBrandBadge />
          <TouchableOpacity testID="my-events-create" accessibilityRole="button" accessibilityLabel="Create event" style={[styles.createButton, { backgroundColor: colors.primary }]} activeOpacity={0.78} onPress={() => router.push("/create-event")}>
            <Plus size={16} color={colors.primaryButtonText} />
            <Text style={[styles.createText, { color: colors.primaryButtonText }]}>Create</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.titleBlock}>
          <Text style={[styles.title, { color: colors.foreground }]}>My events</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Manage events you organize, review attendance, and remove listings when needed.</Text>
        </View>

        {isLoading ? (
          <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <ActivityIndicator accessibilityLabel="Loading events" aria-label="Loading events" color={colors.primary} />
            <Text style={[styles.stateTitle, { color: colors.foreground }]}>Loading events...</Text>
          </View>
        ) : isError ? (
          <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <CalendarDays size={26} color={colors.destructive} />
            <Text style={[styles.stateTitle, { color: colors.foreground }]}>Could not load events</Text>
            {isLiveMode ? <Text style={[styles.stateSubtitle, { color: colors.mutedForeground }]}>Check your connection and try again.</Text> : <LocalEventFeedback readError={localEventsQuery.isError} fetching={localEventsQuery.isFetching} onRetry={() => { void localEventsQuery.refetch(); }} />}
          </View>
        ) : ownedEvents.length === 0 ? (
          <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <CalendarDays size={30} color={colors.primary} />
            <Text style={[styles.stateTitle, { color: colors.foreground }]}>No events yet</Text>
            <Text style={[styles.stateSubtitle, { color: colors.mutedForeground }]}>Create an event to manage your organizer listings.</Text>
            <TouchableOpacity testID="my-events-empty-create" accessibilityRole="button" accessibilityLabel="Create first event" style={[styles.emptyButton, { backgroundColor: colors.primary }]} activeOpacity={0.78} onPress={() => router.push("/create-event")}>
              <Plus size={16} color={colors.primaryButtonText} />
              <Text style={[styles.emptyButtonText, { color: colors.primaryButtonText }]}>Create event</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View>
            <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>{ownedEvents.length} event{ownedEvents.length === 1 ? "" : "s"}</Text>
            {ownedEvents.map((event) => <MyEventCard key={JSON.stringify([translationScope, event.id])} event={event} canRemove={!eventRemoval.isPending(event.id)} pending={eventRemoval.isPending(event.id)} onRemove={handleRemoveEvent}
              translation={{ memberId: authUserId ?? "", eligible: isLiveMode && !event.isSynthetic && event.status === "published", isAccessible: () => isEventTranslationAccessible(event) }} />)}
          </View>
        )}
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 18, paddingHorizontal: 16, paddingBottom: 122 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 22 },
  createButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 15, borderRadius: 999 },
  createText: { fontSize: 13, fontWeight: "700" as const },
  titleBlock: { marginBottom: 18 },
  title: { fontSize: 28, fontWeight: "800" as const },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 6 },
  sectionLabel: { fontSize: 12, fontWeight: "700" as const, textTransform: "uppercase", letterSpacing: 0, marginBottom: 10 },
  card: { borderRadius: 20, borderWidth: 1, overflow: "hidden", marginBottom: 14 },
  cover: { width: "100%", height: 142 },
  cardBody: { padding: 13 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  titleWrap: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, fontWeight: "700" as const },
  meta: { fontSize: 12, marginTop: 3 },
  infoRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 },
  infoItem: { minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4 },
  infoText: { fontSize: 12, fontWeight: "700" as const },
  statusPill: { alignSelf: "flex-start", minHeight: 30, justifyContent: "center", paddingHorizontal: 10, borderRadius: 15, marginTop: 12 },
  statusText: { fontSize: 12, fontWeight: "700" as const },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12 },
  secondaryAction: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 999 },
  secondaryActionText: { fontSize: 13, fontWeight: "700" as const },
  removeAction: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 13, borderRadius: 999 },
  removeActionText: { fontSize: 13, fontWeight: "700" as const },
  disabledAction: { opacity: 0.45 },
  stateCard: { minHeight: 220, alignItems: "center", justifyContent: "center", borderRadius: 20, borderWidth: 1, padding: 20 },
  stateTitle: { fontSize: 17, fontWeight: "700" as const, marginTop: 12, textAlign: "center" },
  stateSubtitle: { fontSize: 13, lineHeight: 19, marginTop: 6, textAlign: "center" },
  emptyButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 16, borderRadius: 999, marginTop: 18 },
  emptyButtonText: { fontSize: 13, fontWeight: "700" as const },
});
