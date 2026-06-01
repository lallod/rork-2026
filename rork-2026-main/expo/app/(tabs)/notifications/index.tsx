import React, { useState, useCallback, useEffect, useMemo } from "react";
import {
  View, Text, StyleSheet, SectionList, TouchableOpacity, RefreshControl, Platform, ScrollView,
} from "react-native";
import { Settings, CheckCheck, Sparkles } from "lucide-react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { AppNotification } from "@/mocks/notifications";
import { mockPosts } from "@/mocks/posts";
import { mockEvents } from "@/mocks/events";
import { mockQuestions } from "@/mocks/questions";
import NotificationItem from "@/components/NotificationItem";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { fetchLiveNotifications, markLiveNotificationsRead } from "@/lib/api/notifications";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { openChat } from "@/lib/routing/chat";
import { fetchLocalNotifications, markLocalNotificationsRead } from "@/lib/notifications/localNotifications";
import { firstParam } from "@/lib/routing/params";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalEventAdminState } from "@/lib/events/localEventAdminState";
import { applyLocalEventAdminState } from "@/lib/events/publicEventVisibility";
import { isNotificationVisible } from "@/lib/notifications/visibility";
import { LONG_LIST_PERFORMANCE_PROPS } from "@/lib/ui/listPerformance";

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

function sectionNotifications(notifications: AppNotification[]) {
  const today: AppNotification[] = []; const yesterday: AppNotification[] = []; const earlier: AppNotification[] = [];
  notifications.forEach((n) => {
    const t = n.timeAgo.toLowerCase();
    if (t.includes("m") || t.includes("h") || t === "just now") today.push(n);
    else if (t.includes("1d") || t.includes("1 day")) yesterday.push(n);
    else earlier.push(n);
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
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);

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
    enabled: isLiveMode && !isCurrentUserLoading,
  });
  const localNotificationsQuery = useQuery({
    queryKey: queryKeys.notifications.local(liveCurrentUserId),
    queryFn: () => fetchLocalNotifications(liveCurrentUserId),
    enabled: !isLiveMode,
    refetchOnMount: "always",
  });
  const localEventAdminStateQuery = useQuery({
    queryKey: queryKeys.events.localAdminState,
    queryFn: fetchLocalEventAdminState,
    enabled: !isLiveMode,
    refetchOnMount: "always",
    staleTime: 0,
  });
  const localEventsQuery = useQuery({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    enabled: !isLiveMode,
    initialData: [],
    refetchOnMount: "always",
  });
  const notifications = useMemo(
    () => isLiveMode ? (liveNotificationsQuery.data ?? []) : (localNotificationsQuery.data ?? []),
    [isLiveMode, liveNotificationsQuery.data, localNotificationsQuery.data]
  );
  const localEventsWithAdminState = useMemo(
    () => applyLocalEventAdminState([...(localEventsQuery.data ?? []), ...mockEvents], localEventAdminStateQuery.data),
    [localEventAdminStateQuery.data, localEventsQuery.data]
  );
  const visibleNotifications = useMemo(() => {
    return notifications.filter((notification) => isNotificationVisible({
      notification,
      currentUserId: currentUser.id,
      liveCurrentUserId,
      profiles,
      posts: isLiveMode ? [] : mockPosts,
      questions: isLiveMode ? [] : mockQuestions,
      events: isLiveMode ? [] : localEventsWithAdminState,
      isLiveMode,
      isLocalEventAdminStateLoading: localEventAdminStateQuery.isLoading,
    }));
  }, [currentUser.id, isLiveMode, liveCurrentUserId, localEventAdminStateQuery.isLoading, localEventsWithAdminState, notifications, profiles]);

  const markReadMutation = useMutation({
    mutationFn: (notificationId?: string) => markLiveNotificationsRead(notificationId, liveCurrentUserId),
    onSuccess: (nextNotifications) => {
      queryClient.setQueryData(queryKeys.notifications.live(liveCurrentUserId), nextNotifications);
    },
  });

  const filteredNotifications = visibleNotifications.filter((n) => {
    if (activeFilter === "unread") return !n.read;
    if (activeFilter === "matches") return n.type === "match" || n.type === "superlike";
    if (activeFilter === "social") return n.type === "like" || n.type === "comment" || n.type === "follow" || n.type === "mention";
    if (activeFilter === "events") return n.type === "event" || n.entityType === "event";
    if (activeFilter === "services") return n.entityType === "service";
    return true;
  });

  const sections = sectionNotifications(filteredNotifications);
  const unreadCount = visibleNotifications.filter((n) => !n.read).length;
  const isNotificationsLoading = isLiveMode ? liveNotificationsQuery.isLoading : localNotificationsQuery.isLoading;
  const isNotificationsError = isLiveMode ? liveNotificationsQuery.isError : localNotificationsQuery.isError;
  const emptyCopy = getEmptyNotificationCopy(activeFilter, isNotificationsLoading, isNotificationsError);
  const markAllRead = useCallback(() => {
    if (isLiveMode) {
      markReadMutation.mutate(undefined);
      return;
    }

    void markLocalNotificationsRead(liveCurrentUserId, notifications).then((nextNotifications) => {
      queryClient.setQueryData(queryKeys.notifications.local(liveCurrentUserId), nextNotifications);
    });
  }, [isLiveMode, liveCurrentUserId, markReadMutation, notifications, queryClient]);
  const handleRefresh = useCallback(() => {
    if (isLiveMode) {
      void liveNotificationsQuery.refetch();
      return;
    }

    void localNotificationsQuery.refetch();
  }, [isLiveMode, liveNotificationsQuery, localNotificationsQuery]);
  const handleNotificationPress = useCallback((notification: AppNotification) => {
    if (isLiveMode) {
      markReadMutation.mutate(notification.id);
    } else {
      void markLocalNotificationsRead(liveCurrentUserId, notifications, notification.id).then((nextNotifications) => {
        queryClient.setQueryData(queryKeys.notifications.local(liveCurrentUserId), nextNotifications);
      });
    }
    if (notification.type === "match" || notification.type === "superlike") {
      openChat({ userId: notification.userId, userName: notification.userName });
      return;
    }
    if (notification.type === "event") {
      if (notification.entityId) {
        router.push({ pathname: "/event-detail", params: { eventId: notification.entityId } });
        return;
      }
      router.push("/events");
      return;
    }
    if (notification.entityType === "service" && notification.entityId) {
      router.push({ pathname: "/service-profile", params: { providerId: notification.entityId } });
      return;
    }
    if (notification.entityType === "post" && notification.entityId) {
      router.push({ pathname: "/post-detail", params: { postId: notification.entityId } });
      return;
    }
    if (notification.entityType === "question" && notification.entityId) {
      router.push({ pathname: "/question-detail", params: { questionId: notification.entityId } });
      return;
    }
    if (notification.type === "comment" || notification.type === "like" || notification.type === "mention") {
      router.push({ pathname: "/user-profile", params: { userId: notification.userId, source: "notification" } });
      return;
    }
    router.push({ pathname: "/user-profile", params: { userId: notification.userId, source: "notification" } });
  }, [isLiveMode, liveCurrentUserId, markReadMutation, notifications, queryClient]);

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="alerts" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  const headerContent = (
    <>
      <View style={styles.headerLeft}>
        <AppBrandBadge />
      </View>
      <View style={styles.headerCenter}>
        <View style={styles.titleRow}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Notifications</Text>
          {unreadCount > 0 && <View style={[styles.countBadge, { backgroundColor: colors.accent }]}><Text style={[styles.countText, { color: "#FFFFFF" }]}>{unreadCount}</Text></View>}
        </View>
        <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>Activity and updates</Text>
      </View>
      <View style={styles.headerRight}>
        {unreadCount > 0 && <TouchableOpacity testID="notifications-mark-all-read" accessibilityRole="button" style={[styles.markReadButton, { backgroundColor: colors.accent + "14" }]} accessibilityLabel="Mark all notifications read" onPress={markAllRead} activeOpacity={0.7}><CheckCheck size={16} color={colors.accent} /></TouchableOpacity>}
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
    </>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {Platform.OS === "web" ? (
        <View style={[styles.customHeader, { paddingTop: insets.top + 4, backgroundColor: colors.glass }]}>{headerContent}</View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.customHeader, { paddingTop: insets.top + 4 }]}>{headerContent}</BlurView>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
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
            <Text style={[styles.filterText, { color: colors.mutedForeground }, activeFilter === filter.value && { color: colors.primaryButtonText }]}>{filter.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <SectionList {...LONG_LIST_PERFORMANCE_PROPS} sections={sections}
        renderItem={({ item, index }) => <NotificationItem notification={item} index={index} onPress={() => handleNotificationPress(item)} />}
        renderSectionHeader={({ section }) => <View style={[styles.sectionHeader, { backgroundColor: colors.background }]}><Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>{section.title}</Text></View>}
        keyExtractor={(item) => item.id} showsVerticalScrollIndicator={false} contentContainerStyle={styles.list} stickySectionHeadersEnabled={false}
        refreshControl={<RefreshControl refreshing={false} onRefresh={handleRefresh} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.card} />}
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
  customHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 6, zIndex: 10 },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  headerCenter: { flex: 1, alignItems: "center", marginHorizontal: 12 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  headerTitle: { fontSize: 17, fontWeight: "900" as const },
  headerSubtitle: { fontSize: 11, fontWeight: "700" as const, marginTop: 1 },
  countBadge: { borderRadius: 10, minWidth: 20, height: 20, justifyContent: "center", alignItems: "center", paddingHorizontal: 6 },
  countText: { fontSize: 11, fontWeight: "700" as const },
  headerRight: { flexDirection: "row", gap: 8 },
  markReadButton: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  settingsButton: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  filterRow: { flexDirection: "row", paddingHorizontal: 16, paddingVertical: 8, gap: 6 },
  filterChip: { minHeight: 40, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, justifyContent: "center" },
  filterText: { fontSize: 13, fontWeight: "600" as const },
  sectionHeader: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  sectionTitle: { fontSize: 12, fontWeight: "700" as const, textTransform: "uppercase" as const, letterSpacing: 0.8 },
  list: { paddingBottom: 100 },
  emptyState: { alignItems: "center", paddingTop: 60, paddingHorizontal: 32 },
  emptyIconWrap: { width: 64, height: 64, borderRadius: 32, justifyContent: "center", alignItems: "center", marginBottom: 16 },
  emptyTitle: { fontSize: 18, fontWeight: "700" as const },
  emptySubtitle: { fontSize: 14, textAlign: "center" as const, marginTop: 6 },
});
