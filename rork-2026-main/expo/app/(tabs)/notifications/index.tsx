import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { View, StyleSheet, SectionList, Platform, ScrollView } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";

import { Settings, CheckCheck, Sparkles } from "lucide-react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import type { AppNotification } from "@/types/domain";
import NotificationItem from "@/components/NotificationItem";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import AccessibleRefreshControl from "@/components/AccessibleRefreshControl";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { fetchLiveNotifications, markLiveNotificationsRead } from "@/lib/api/notifications";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { openAppNotification } from "@/lib/notifications/navigation";
import { fetchLocalNotifications, markLocalNotificationsRead } from "@/lib/notifications/localNotifications";
import { firstParam } from "@/lib/routing/params";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import LocalEventFeedback from "@/components/LocalEventFeedback";
import { fetchLocalEventVisibilityState } from "@/lib/events/localEventVisibilityState";
import { applyLocalEventVisibilityState } from "@/lib/events/publicEventVisibility";
import { isNotificationVisible } from "@/lib/notifications/visibility";
import { LONG_LIST_PERFORMANCE_PROPS } from "@/lib/ui/listPerformance";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";

type FilterType = "all" | "unread" | "matches" | "social" | "events" | "services";
const FILTERS: { label: string; value: FilterType }[] = [
  { label: "All", value: "all" },
  { label: "Unread", value: "unread" },
  { label: "Matches", value: "matches" },
  { label: "Social", value: "social" },
  { label: "Events", value: "events" },
  { label: "Services", value: "services" },
];

function normalizeNotificationFilter(value?: string): FilterType {
  return FILTERS.some((filter) => filter.value === value) ? value as FilterType : "all";
}

function getNotificationFilterHref(filter: FilterType) {
  return filter === "all" ? "/notifications" : `/notifications?filter=${encodeURIComponent(filter)}`;
}

function syncWebNotificationFilterUrl(filter: FilterType) {
  if (Platform.OS !== "web" || typeof window === "undefined" || typeof window.history?.replaceState !== "function") {
    return;
  }

  const href = getNotificationFilterHref(filter);
  if (window.location.pathname === "/notifications" && `${window.location.pathname}${window.location.search}` !== href) {
    window.history.replaceState(window.history.state, "", href);
  }
}

function sectionNotifications(notifications: AppNotification[], now = new Date()) {
  const today: AppNotification[] = []; const yesterday: AppNotification[] = []; const earlier: AppNotification[] = [];
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const yesterdayStart = new Date(todayStart);
  yesterdayStart.setDate(yesterdayStart.getDate() - 1);
  notifications.forEach((n) => {
    if (n.createdAt) {
      const createdAt = new Date(n.createdAt).getTime();
      if (createdAt >= todayStart.getTime() && createdAt <= now.getTime()) today.push(n);
      else if (createdAt >= yesterdayStart.getTime() && createdAt < todayStart.getTime()) yesterday.push(n);
      else earlier.push(n);
    } else {
      // Older local fixtures have only a relative label, not a timestamp.
      const t = n.timeAgo.trim().toLowerCase();
      if (/^\d+[mh] ago$/.test(t) || t === "just now") today.push(n);
      else if (/^1(?:d| day) ago$/.test(t)) yesterday.push(n);
      else earlier.push(n);
    }
  });
  const sections: { title: string; data: AppNotification[] }[] = [];
  if (today.length > 0) sections.push({ title: "Today", data: today });
  if (yesterday.length > 0) sections.push({ title: "Yesterday", data: yesterday });
  if (earlier.length > 0) sections.push({ title: "Earlier", data: earlier });
  if (sections.length === 0 && notifications.length > 0) sections.push({ title: "Recent", data: notifications });
  return sections;
}

function getEmptyNotificationCopy(filter: FilterType, isLoading: boolean, isError: boolean) {
  if (isLoading) {
    return {
      title: "Loading notifications...",
      subtitle: "Checking your latest activity.",
    };
  }

  if (isError) {
    return {
      title: "Could not load notifications",
      subtitle: "Connection unavailable. Pull to refresh and try again.",
    };
  }

  if (filter === "unread") {
    return {
      title: "No unread notifications",
      subtitle: "You are caught up. New activity will appear here.",
    };
  }

  if (filter === "matches") {
    return {
      title: "No match updates",
      subtitle: "New matches and super likes will appear here.",
    };
  }

  if (filter === "social") {
    return {
      title: "No social activity",
      subtitle: "Likes, comments, follows and mentions will appear here.",
    };
  }

  if (filter === "events") {
    return {
      title: "No event notifications",
      subtitle: "RSVPs and event updates will appear here.",
    };
  }

  if (filter === "services") {
    return {
      title: "No service notifications yet",
      subtitle: "Messages, reviews and service updates will appear here.",
    };
  }

  return {
    title: "No notifications",
    subtitle: "We will let you know when something happens.",
  };
}

export default function NotificationsScreen() {
  const params = useLocalSearchParams<{ filter?: string | string[] }>();
  const initialFilter = normalizeNotificationFilter(firstParam(params.filter));
  const [activeFilter, setActiveFilter] = useState<FilterType>(initialFilter);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [isMarkingAllRead, setIsMarkingAllRead] = useState(false);
  const [pendingReadNotificationIds, setPendingReadNotificationIds] = useState<Set<string>>(() => new Set());
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const notificationAccount = useMemo(() => ({ userId: liveCurrentUserId, mode: dataSourceMode }), [dataSourceMode, liveCurrentUserId]);
  const notificationAccountRef = useRef<typeof notificationAccount | null>(notificationAccount);
  notificationAccountRef.current = notificationAccount;

  useEffect(() => {
    notificationAccountRef.current = notificationAccount;
    setSyncNotice(null);
    setIsMarkingAllRead(false);
    setPendingReadNotificationIds(new Set());
    return () => { notificationAccountRef.current = null; };
  }, [notificationAccount]);

  useEffect(() => {
    setActiveFilter(initialFilter);
  }, [initialFilter]);

  useEffect(() => {
    syncWebNotificationFilterUrl(initialFilter);
    const timer = Platform.OS === "web" && typeof window !== "undefined"
      ? window.setTimeout(() => syncWebNotificationFilterUrl(initialFilter), 120)
      : undefined;
    return () => {
      if (timer) window.clearTimeout(timer);
    };
  }, [initialFilter]);
  const liveNotificationsQuery = useQuery({
    queryKey: queryKeys.notifications.live(liveCurrentUserId),
    queryFn: () => fetchLiveNotifications(liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
  });
  const localNotificationsQuery = useQuery({
    queryKey: queryKeys.notifications.local(liveCurrentUserId),
    queryFn: () => fetchLocalNotifications(liveCurrentUserId),
    enabled: !isLiveMode,
    refetchOnMount: "always",
  });
  const preferencesQuery = useQuery<LiveUserPreference>({
    queryKey: queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode),
    queryFn: () => isLiveMode ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: !isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId)),
    staleTime: 10_000,
  });
  const hiddenProfileIds = useMemo(() => preferencesQuery.data?.hiddenProfileIds ?? [], [preferencesQuery.data?.hiddenProfileIds]);
  const blockedProfileIds = useMemo(() => preferencesQuery.data?.blockedProfileIds ?? [], [preferencesQuery.data?.blockedProfileIds]);
  const localEventVisibilityStateQuery = useQuery({
    queryKey: queryKeys.events.localVisibilityState,
    queryFn: fetchLocalEventVisibilityState,
    enabled: !isLiveMode,
    refetchOnMount: "always",
    staleTime: 0,
  });
  const localEventsQuery = useQuery({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    enabled: !isLiveMode,
    retry: false,
    refetchOnMount: "always",
  });
  const localEventReadBlocked = !isLiveMode && (!localEventsQuery.isSuccess || !localEventVisibilityStateQuery.isSuccess);
  const localEventReadError = !isLiveMode && (localEventsQuery.isError || localEventVisibilityStateQuery.isError);
  const notifications = useMemo(
    () => isLiveMode ? (liveNotificationsQuery.data ?? []) : (localNotificationsQuery.data ?? []),
    [isLiveMode, liveNotificationsQuery.data, localNotificationsQuery.data]
  );
  const localEventsWithVisibilityState = useMemo(
    () => localEventReadBlocked ? [] : applyLocalEventVisibilityState(localEventsQuery.data ?? [], localEventVisibilityStateQuery.data),
    [localEventReadBlocked, localEventVisibilityStateQuery.data, localEventsQuery.data]
  );
  const visibleNotifications = useMemo(() => {
    return notifications.filter((notification) => isNotificationVisible({
      notification,
      currentUserId: currentUser.id,
      liveCurrentUserId,
      profiles,
      posts: [],
      questions: [],
      events: isLiveMode ? [] : localEventsWithVisibilityState,
      hiddenProfileIds,
      blockedProfileIds,
      isLiveMode,
      isLocalEventVisibilityStateLoading: localEventReadBlocked,
    }));
  }, [blockedProfileIds, currentUser.id, hiddenProfileIds, isLiveMode, liveCurrentUserId, localEventReadBlocked, localEventsWithVisibilityState, notifications, profiles]);

  const markReadMutation = useMutation({
    mutationFn: (request: { account: typeof notificationAccount; notificationId?: string; notifications: AppNotification[] }) => {
      if (!request.account.userId || notificationAccountRef.current !== request.account) {
        throw new Error("Missing current user");
      }
      return request.account.mode === "live"
        ? markLiveNotificationsRead(request.notificationId, request.account.userId)
        : markLocalNotificationsRead(request.account.userId, request.notifications, request.notificationId);
    },
    onSuccess: (nextNotifications, request) => {
      if (notificationAccountRef.current !== request.account) return;
      const key = request.account.mode === "live"
        ? queryKeys.notifications.live(request.account.userId)
        : queryKeys.notifications.local(request.account.userId);
      // Read acknowledgements must not replace newer cached rows with an older response.
      const acknowledgedIds = new Set(nextNotifications.filter((notification) => notification.read).map((notification) => notification.id));
      queryClient.setQueryData<AppNotification[]>(key, (current) => (current ?? nextNotifications).map((notification) => (
        acknowledgedIds.has(notification.id) ? { ...notification, read: true } : notification
      )));
      setSyncNotice(null);
    },
    onError: (_error, request) => {
      if (notificationAccountRef.current !== request.account) return;
      setSyncNotice("Could not mark notifications as read. Try again.");
    },
    onSettled: (_data, _error, request) => {
      if (notificationAccountRef.current !== request.account) return;
      if (!request.notificationId) setIsMarkingAllRead(false);
      setPendingReadNotificationIds((previous) => {
        const next = new Set(previous);
        if (request.notificationId) next.delete(request.notificationId);
        return next;
      });
      const key = request.account.mode === "live"
        ? queryKeys.notifications.live(request.account.userId)
        : queryKeys.notifications.local(request.account.userId);
      void queryClient.invalidateQueries({ queryKey: key, exact: true });
    },
  });

  const filteredNotifications = visibleNotifications.filter((n) => {
    if (activeFilter === "unread") return !n.read;
    if (activeFilter === "matches") return n.type === "match" || n.type === "message" || n.type === "superlike";
    if (activeFilter === "social") return n.type === "like" || n.type === "comment" || n.type === "follow" || n.type === "mention";
    if (activeFilter === "events") return n.type === "event" || n.entityType === "event";
    if (activeFilter === "services") return n.type === "service" || n.entityType === "service";
    return true;
  });

  const sections = sectionNotifications(filteredNotifications);
  const unreadCount = visibleNotifications.filter((n) => !n.read).length;
  const isNotificationsLoading = isLiveMode ? liveNotificationsQuery.isLoading : localNotificationsQuery.isLoading || (activeFilter === "events" && localEventReadBlocked && !localEventReadError);
  const isNotificationsError = isLiveMode ? liveNotificationsQuery.isError : localNotificationsQuery.isError || (activeFilter === "events" && localEventReadError);
  const emptyCopy = getEmptyNotificationCopy(activeFilter, isNotificationsLoading, isNotificationsError);
  const isReadMutationBusy = isMarkingAllRead || pendingReadNotificationIds.size > 0;
  const isRefreshing = Boolean(isLiveMode ? liveNotificationsQuery.isRefetching
    : localNotificationsQuery.isRefetching || localEventsQuery.isRefetching || localEventVisibilityStateQuery.isRefetching);
  const markAllRead = useCallback(() => {
    if (isReadMutationBusy || (isLiveMode && !liveCurrentUserId)) {
      return;
    }

    setIsMarkingAllRead(true);
    markReadMutation.mutate({ account: notificationAccount, notifications });
  }, [isLiveMode, isReadMutationBusy, liveCurrentUserId, markReadMutation, notificationAccount, notifications]);
  const handleRefresh = useCallback(() => {
    if (isLiveMode) {
      void liveNotificationsQuery.refetch();
      return;
    }

    void localNotificationsQuery.refetch();
    void localEventsQuery.refetch();
    void localEventVisibilityStateQuery.refetch();
  }, [isLiveMode, liveNotificationsQuery, localNotificationsQuery, localEventsQuery, localEventVisibilityStateQuery]);
  const handleNotificationPress = useCallback((notification: AppNotification) => {
    if (!visibleNotifications.some((item) => item.id === notification.id)) return;
    if (isMarkingAllRead || pendingReadNotificationIds.has(notification.id) || (isLiveMode && !liveCurrentUserId)) {
      return;
    }

    setPendingReadNotificationIds((previous) => new Set(previous).add(notification.id));
    markReadMutation.mutate({ account: notificationAccount, notificationId: notification.id, notifications });
    openAppNotification(notification);
  }, [isLiveMode, isMarkingAllRead, liveCurrentUserId, markReadMutation, notificationAccount, notifications, pendingReadNotificationIds, visibleNotifications]);

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="alerts" isError={isCurrentUserError} errorMessage={errorMessage} showBottomNav={false} />;
  }

  const headerContent = (
    <>
      <View style={styles.headerTop}>
      <View testID="notifications-brand" style={styles.headerLeft}>
        <AppBrandBadge />
      </View>
      <View style={styles.headerRight}>
        {unreadCount > 0 && <TouchableOpacity testID="notifications-mark-all-read" accessibilityRole="button" style={[styles.markReadButton, { backgroundColor: colors.accent + "14" }, isReadMutationBusy && styles.disabledAction]} accessibilityLabel="Mark all notifications read" accessibilityState={{ disabled: isReadMutationBusy, busy: isReadMutationBusy }} aria-disabled={isReadMutationBusy} disabled={isReadMutationBusy} onPress={markAllRead} activeOpacity={0.7}><CheckCheck size={16} color={colors.accent} /></TouchableOpacity>}
        <TouchableOpacity
          testID="notifications-settings-button"
          accessibilityRole="button"
          accessibilityLabel="Open notification settings"
          style={[styles.settingsButton, { backgroundColor: colors.secondary }]}
          activeOpacity={0.7}
          onPress={() => router.push({ pathname: "/settings-detail", params: { section: "notifications" } } as never)}
        >
          <Settings size={17} color={colors.primary} />
        </TouchableOpacity>
      </View>
      </View>
      <View style={styles.titleRow}>
        <Text testID="notifications-header-title" style={[styles.headerTitle, { color: colors.foreground }]}>Notifications</Text>
        {unreadCount > 0 && <View style={[styles.countBadge, { backgroundColor: colors.accent }]}><Text style={[styles.countText, { color: "#FFFFFF" }]}>{unreadCount}</Text></View>}
      </View>
    </>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {Platform.OS === "web" ? (
        <View style={[styles.customHeader, { paddingTop: insets.top + 4, backgroundColor: colors.glass }]}>{headerContent}</View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.customHeader, { paddingTop: insets.top + 4 }]}>{headerContent}</BlurView>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroller} contentContainerStyle={styles.filterRow}>
        {FILTERS.map((filter) => (
          <TouchableOpacity
            key={filter.value}
            testID={`notifications-filter-${filter.value}`}
            accessibilityRole="radio"
            accessibilityLabel={`Show ${filter.label.toLowerCase()} notifications`}
            accessibilityState={{ checked: activeFilter === filter.value }}
            aria-checked={activeFilter === filter.value}
            style={[styles.filterChip, { backgroundColor: colors.card }, activeFilter === filter.value && { backgroundColor: colors.primary }]}
            onPress={() => {
              setActiveFilter(filter.value);
              syncWebNotificationFilterUrl(filter.value);
            }}
            activeOpacity={0.7}
          >
            <Text numberOfLines={1} style={[styles.filterText, { color: colors.mutedForeground }, activeFilter === filter.value && { color: colors.primaryButtonText }]}>{filter.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <LocalEventFeedback readError={localEventReadError && (activeFilter === "all" || activeFilter === "unread" || activeFilter === "events")} fetching={localEventsQuery.isFetching || localEventVisibilityStateQuery.isFetching} onRetry={() => { void localEventsQuery.refetch(); void localEventVisibilityStateQuery.refetch(); }} />
      {syncNotice ? (
        <View testID="notifications-sync-notice" style={[styles.syncNotice, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
          <Text style={[styles.syncNoticeText, { color: colors.destructive }]}>{syncNotice}</Text>
        </View>
      ) : null}

      <SectionList {...LONG_LIST_PERFORMANCE_PROPS} sections={sections}
        renderItem={({ item, index }) => {
          const isItemPending = pendingReadNotificationIds.has(item.id);
          return (
            <NotificationItem
              notification={item}
              index={index}
              onPress={() => handleNotificationPress(item)}
              disabled={isMarkingAllRead || isItemPending}
              busy={isMarkingAllRead || isItemPending}
            />
          );
        }}
        renderSectionHeader={({ section }) => <View style={[styles.sectionHeader, { backgroundColor: colors.background }]}><Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>{section.title}</Text></View>}
        keyExtractor={(item) => item.id} showsVerticalScrollIndicator={false} contentContainerStyle={styles.list} stickySectionHeadersEnabled={false}
        refreshControl={<AccessibleRefreshControl accessibilityLabel="Refresh notifications" refreshing={isRefreshing} onRefresh={handleRefresh} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.card} />}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <View style={[styles.emptyIconWrap, { backgroundColor: colors.card }]}><Sparkles size={32} color={colors.mutedForeground} /></View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{emptyCopy.title}</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>{emptyCopy.subtitle}</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: { paddingHorizontal: 16, paddingBottom: 8, zIndex: 10 },
  headerTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 8 },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerTitle: { fontSize: 20, lineHeight: 28, flexShrink: 1, fontWeight: "700" as const },
  countBadge: { borderRadius: 10, minWidth: 20, height: 20, justifyContent: "center", alignItems: "center", paddingHorizontal: 6 },
  countText: { fontSize: 11, fontWeight: "700" as const },
  headerRight: { flexDirection: "row", gap: 8 },
  markReadButton: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  disabledAction: { opacity: 0.55 },
  settingsButton: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  filterScroller: { flexGrow: 0, flexShrink: 0, height: 60, maxHeight: 60 },
  filterRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 8, gap: 6 },
  filterChip: { height: 44, minWidth: 64, paddingHorizontal: 16, borderRadius: 22, justifyContent: "center", alignItems: "center", flexShrink: 0 },
  filterText: { fontSize: 13, fontWeight: "600" as const }, // numberOfLines={1} applied inline
  syncNotice: { marginHorizontal: 16, marginTop: 4, marginBottom: 2, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9 },
  syncNoticeText: { fontSize: 12, fontWeight: "800" as const, textAlign: "center" as const },
  sectionHeader: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  sectionTitle: { fontSize: 12, fontWeight: "700" as const, textTransform: "uppercase" as const, letterSpacing: 0 },
  list: { paddingBottom: 100 },
  emptyState: { alignItems: "center", paddingTop: 60, paddingHorizontal: 32 },
  emptyIconWrap: { width: 64, height: 64, borderRadius: 32, justifyContent: "center", alignItems: "center", marginBottom: 16 },
  emptyTitle: { fontSize: 18, fontWeight: "700" as const },
  emptySubtitle: { fontSize: 14, textAlign: "center" as const, marginTop: 6 },
});
