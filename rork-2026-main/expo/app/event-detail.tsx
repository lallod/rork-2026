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
import { useAppAccess } from "@/contexts/AppAccessContext";
import { fetchLiveEvent, rsvpLiveEvent } from "@/lib/api/events";
import { queryKeys } from "@/lib/api/queryKeys";
import { useAppData } from "@/contexts/AppDataContext";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { firstParam } from "@/lib/routing/params";
import { fetchLiveSavedItems, toggleLiveSavedItem } from "@/lib/api/social";
import { openChat } from "@/lib/routing/chat";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalSavedItems, toggleLocalSavedItem } from "@/lib/social/localSaved";
import { fetchLocalEventRsvp, saveLocalEventRsvp } from "@/lib/events/localRsvps";

function formatSpotCount(count: number) {
  return `${count} ${count === 1 ? "spot" : "spots"} left`;
}

function isNotFoundError(error: unknown) {
  return error instanceof Error && /not found|removed/i.test(error.message);
}

export default function EventDetailScreen() {
  const params = useLocalSearchParams<{ eventId?: string | string[] }>();
  const eventId = firstParam(params.eventId);
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles } = useAppData();
  const queryClient = useQueryClient();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const shareTarget = useMemo(
    () => getFirstShareTarget(currentUser, profiles),
    [currentUser, profiles]
  );
  const usingLiveEvents = dataSourceMode === "live";
  const liveEventQuery = useQuery({
    queryKey: queryKeys.events.detail(eventId ?? "unknown"),
    queryFn: () => fetchLiveEvent(eventId ?? "", liveCurrentUserId),
    enabled: usingLiveEvents && Boolean(eventId),
    staleTime: 30_000,
    retry: false,
  });
  const localDraftEventsQuery = useQuery<Event[]>({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const fallbackEvent = useMemo(() => {
    if (!eventId) return undefined;
    return (localDraftEventsQuery.data ?? []).find((item) => item.id === eventId)
      ?? mockEvents.find((item) => item.id === eventId);
  }, [eventId, localDraftEventsQuery.data]);
  const liveEvent = usingLiveEvents ? liveEventQuery.data : undefined;
  const event = liveEvent ?? (usingLiveEvents && liveEventQuery.isLoading ? undefined : fallbackEvent);
  const eventUsesLiveApi = Boolean(liveEvent?.id === event?.id);
  const [localRsvp, setLocalRsvp] = useState<boolean | null>(null);
  const [rsvpNotice, setRsvpNotice] = useState<string | null>(null);
  const [localSaved, setLocalSaved] = useState<boolean | null>(null);
  const activeEventId = event?.id ?? eventId ?? "";
  useEffect(() => {
    setLocalRsvp(null);
    setRsvpNotice(null);
    setLocalSaved(null);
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
    queryKey: eventUsesLiveApi ? queryKeys.saved.live(liveCurrentUserId) : queryKeys.saved.local(liveCurrentUserId),
    queryFn: () => eventUsesLiveApi ? fetchLiveSavedItems(liveCurrentUserId) : fetchLocalSavedItems(liveCurrentUserId),
    enabled: Boolean(event?.id),
    staleTime: 10_000,
    refetchOnMount: "always",
    retry: 1,
  });
  const isSaved = localSaved ?? Boolean(event?.id && savedItemsQuery.data?.some((item) => item.entityType === "event" && item.entityId === event.id));
  const organizerUserId = event?.organizerId ?? "";
  const isOwnOrganizer = Boolean(event?.organizerId && isSameLiveUserId(event.organizerId, liveCurrentUserId));
  const canMessageOrganizer = Boolean(organizerUserId) && !isOwnOrganizer;
  const eventNotFound = isNotFoundError(liveEventQuery.error);

  const handleRsvp = async () => {
    if (!event) return;
    const nextIsGoing = !isGoing;
    setLocalRsvp(nextIsGoing);
    setRsvpNotice(nextIsGoing ? "RSVP saved" : "RSVP removed");

    if (eventUsesLiveApi) {
      try {
        const syncedEvent = await rsvpLiveEvent(event.id, nextIsGoing, liveCurrentUserId);
        setLocalRsvp(syncedEvent.isRsvp);
        queryClient.setQueryData(queryKeys.events.detail(event.id), syncedEvent);
        void queryClient.invalidateQueries({ queryKey: queryKeys.events.live });
      } catch {
        setLocalRsvp(isGoing);
        setRsvpNotice("Could not sync RSVP to live backend");
      }
      return;
    }

    try {
      const syncedGoing = await saveLocalEventRsvp(liveCurrentUserId, event.id, nextIsGoing);
      setLocalRsvp(syncedGoing);
      queryClient.setQueryData(queryKeys.events.localRsvp(liveCurrentUserId, event.id), syncedGoing);
    } catch {
      setLocalRsvp(isGoing);
      setRsvpNotice("Could not save RSVP locally");
    }
  };

  const toggleSaved = async () => {
    if (!event) return;
    const previousSaved = isSaved;
    setLocalSaved(!previousSaved);
    if (eventUsesLiveApi) {
      try {
        const syncedSaved = await toggleLiveSavedItem("event", event.id, liveCurrentUserId);
        setLocalSaved(syncedSaved);
        void queryClient.invalidateQueries({ queryKey: queryKeys.saved.live(liveCurrentUserId) });
      } catch {
        setLocalSaved(previousSaved);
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
      queryClient.setQueryData(queryKeys.saved.local(liveCurrentUserId), result.items);
    } catch {
      setLocalSaved(previousSaved);
    }
  };

  if (!event) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.missingState}>
          <Calendar size={38} color={colors.mutedForeground} />
          <Text style={[styles.missingTitle, { color: colors.foreground }]}>
            {liveEventQuery.isLoading ? "Loading event..." : eventNotFound ? "Event not found" : "Could not load event"}
          </Text>
          <Text style={[styles.missingText, { color: colors.mutedForeground }]}>
            {eventNotFound ? "This event may have been removed or is not available in live mode." : liveEventQuery.isError ? "Check that the API is running, then go back and try again." : "This event may have been removed or is not available in live mode."}
          </Text>
          <TouchableOpacity accessibilityLabel="Back to events" style={[styles.missingButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/events")}>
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
          <TouchableOpacity accessibilityLabel="Back to events" style={styles.backButton} activeOpacity={0.75} onPress={() => goBackOrReplace("/events")}>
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
            <TouchableOpacity testID="event-message-organizer" accessibilityLabel={isOwnOrganizer ? "This is your event listing" : "Message event organizer"} style={[styles.messageButton, { backgroundColor: colors.secondary }, !canMessageOrganizer && styles.disabledAction]} activeOpacity={0.75} disabled={!canMessageOrganizer} onPress={() => {
              if (!canMessageOrganizer) return;
              openChat({ userId: organizerUserId, userName: event.organizer });
            }}>
              <MessageCircle size={17} color={colors.primary} />
            </TouchableOpacity>
          </View>

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>About this event</Text>
            <Text style={[styles.description, { color: colors.textSecondary }]}>{event.description}</Text>
          </View>

          {rsvpNotice ? (
            <View style={[styles.noticeCard, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
              <Text style={[styles.noticeText, { color: colors.textSecondary }]}>{rsvpNotice}</Text>
            </View>
          ) : null}

          <View style={styles.actionRow}>
            <TouchableOpacity testID="event-share" accessibilityLabel="Share event with match" style={[styles.secondaryAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, !shareTarget && styles.disabledAction]} activeOpacity={0.75} disabled={!shareTarget} onPress={() => {
              if (!shareTarget) return;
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
            <TouchableOpacity testID="event-save" accessibilityLabel={isSaved ? "Remove saved event" : "Save event"} style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={toggleSaved}>
              <Bookmark size={18} color={isSaved ? colors.gold : colors.primary} fill={isSaved ? colors.gold : "transparent"} />
            </TouchableOpacity>
            <TouchableOpacity testID="event-report" accessibilityLabel="Report event" style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={() => router.push({ pathname: "/report", params: { targetType: "event", targetId: event.id } })}>
              <Flag size={18} color={colors.destructive} />
            </TouchableOpacity>
            <TouchableOpacity testID="event-rsvp" accessibilityLabel={isGoing ? "Remove event RSVP" : "RSVP to event"} style={[styles.primaryAction, { backgroundColor: isGoing ? colors.success : colors.primary }]} activeOpacity={0.78} onPress={handleRsvp}>
              {isGoing && <Check size={17} color="#FFFFFF" />}
              <Text style={styles.primaryActionText}>{isGoing ? "Going" : "RSVP"}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingBottom: 96 },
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
  body: { padding: 16, gap: 16 },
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
  actionRow: { flexDirection: "row", gap: 10 },
  secondaryAction: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 19, paddingVertical: 13, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  disabledAction: { opacity: 0.5 },
  secondaryActionText: { fontSize: 14, fontWeight: "900" as const },
  iconAction: { width: 46, borderWidth: StyleSheet.hairlineWidth, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  primaryAction: { flex: 1.4, borderRadius: 19, paddingVertical: 13, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  primaryActionText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" as const },
});
