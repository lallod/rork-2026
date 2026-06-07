import React, { useMemo } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Platform } from "react-native";
import { BlurView } from "expo-blur";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Bell, Heart, Home, MessageCircle, User } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { mockEvents } from "@/mocks/events";
import { mockPosts } from "@/mocks/posts";
import { mockQuestions } from "@/mocks/questions";
import { fetchLiveMessageRequests } from "@/lib/api/social";
import { fetchLiveNotifications } from "@/lib/api/notifications";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalEventAdminState } from "@/lib/events/localEventAdminState";
import { applyLocalEventAdminState } from "@/lib/events/publicEventVisibility";
import { fetchLocalMessageRequests } from "@/lib/messages/localRequests";
import { fetchLocalNotifications } from "@/lib/notifications/localNotifications";
import { isNotificationVisible } from "@/lib/notifications/visibility";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";

type NavKey = "feed" | "dating" | "chat" | "alerts" | "profile";

const NAV_ITEMS: { key: NavKey; label: string; route: string; icon: typeof Home; hasDot?: boolean }[] = [
  { key: "feed", label: "Feed", route: "/", icon: Home },
  { key: "dating", label: "Dating", route: "/swipe", icon: Heart },
  { key: "chat", label: "Chat", route: "/messages", icon: MessageCircle, hasDot: true },
  { key: "alerts", label: "Notifications", route: "/notifications", icon: Bell, hasDot: true },
  { key: "profile", label: "Profile", route: "/profile", icon: User },
];

export default function AppBottomNav({ active = "feed", floating = true }: { active?: NavKey; floating?: boolean }) {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading } = useAppData();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const liveMessageRequestsQuery = useQuery({
    queryKey: queryKeys.messages.requests(liveCurrentUserId),
    queryFn: () => fetchLiveMessageRequests(liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 15_000,
  });
  const localMessageRequestsQuery = useQuery({
    queryKey: queryKeys.messages.localRequests(liveCurrentUserId),
    queryFn: () => fetchLocalMessageRequests(liveCurrentUserId),
    enabled: !isLiveMode,
    refetchOnMount: "always",
  });
  const liveNotificationsQuery = useQuery({
    queryKey: queryKeys.notifications.live(liveCurrentUserId),
    queryFn: () => fetchLiveNotifications(liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 15_000,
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
  const localEventsWithAdminState = useMemo(
    () => applyLocalEventAdminState([...(localEventsQuery.data ?? []), ...mockEvents], localEventAdminStateQuery.data),
    [localEventAdminStateQuery.data, localEventsQuery.data]
  );
  const chatUnreadCount = useMemo(() => {
    const canShowRequester = (requesterId: string) => {
      if (isSameLiveUserId(requesterId, currentUser.id) || isSameLiveUserId(requesterId, liveCurrentUserId)) {
        return true;
      }

      const profile = profiles.find((item) => isSameLiveUserId(item.id, requesterId));
      return !profile || isPublicProfile(profile);
    };

    if (isLiveMode) {
      return (liveMessageRequestsQuery.data ?? []).filter((request) => canShowRequester(request.userId)).length;
    }

    return (localMessageRequestsQuery.data ?? []).filter((request) => canShowRequester(request.requesterId)).length;
  }, [currentUser.id, isLiveMode, liveCurrentUserId, liveMessageRequestsQuery.data, localMessageRequestsQuery.data, profiles]);
  const alertsUnreadCount = useMemo(() => {
    const notifications = isLiveMode ? (liveNotificationsQuery.data ?? []) : (localNotificationsQuery.data ?? []);
    const hiddenProfileIds = preferencesQuery.data?.hiddenProfileIds ?? [];
    const blockedProfileIds = preferencesQuery.data?.blockedProfileIds ?? [];
    return notifications.filter((notification) => (
      !notification.read
      && isNotificationVisible({
        notification,
        currentUserId: currentUser.id,
        liveCurrentUserId,
        profiles,
        posts: isLiveMode ? [] : mockPosts,
        questions: isLiveMode ? [] : mockQuestions,
        events: isLiveMode ? [] : localEventsWithAdminState,
        hiddenProfileIds,
        blockedProfileIds,
        isLiveMode,
        isLocalEventAdminStateLoading: localEventAdminStateQuery.isLoading,
      })
    )).length;
  }, [currentUser.id, isLiveMode, liveCurrentUserId, liveNotificationsQuery.data, localEventAdminStateQuery.isLoading, localEventsWithAdminState, localNotificationsQuery.data, preferencesQuery.data?.blockedProfileIds, preferencesQuery.data?.hiddenProfileIds, profiles]);
  const content = (
    <View style={styles.navRow}>
      {NAV_ITEMS.map((item) => {
        const focused = active === item.key;
        const unreadCount = item.key === "chat" ? chatUnreadCount : item.key === "alerts" ? alertsUnreadCount : 0;
        const Icon = item.icon;
        return (
          <TouchableOpacity
            key={item.key}
            testID={`bottom-nav-${item.key}`}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: focused }}
            aria-selected={focused}
            style={styles.navItem}
            activeOpacity={0.75}
            onPress={() => {
              router.replace(item.route as never);
            }}
          >
            <View style={styles.iconWrap}>
              {focused && <View style={[styles.activeGlow, { backgroundColor: colors.accent + "12" }]} />}
              <Icon size={22} color={focused ? colors.primary : colors.tabInactive} strokeWidth={focused ? 2.3 : 1.7} />
              {item.hasDot && unreadCount > 0 && <View testID={`bottom-nav-${item.key}-unread-dot`} style={[styles.unreadDot, { backgroundColor: colors.accent }]} />}
            </View>
            <Text style={[styles.navLabel, { color: focused ? colors.primary : colors.tabInactive }]}>{item.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return Platform.OS === "web" ? (
    <View style={[styles.container, floating && styles.floatingContainer, { backgroundColor: colors.background, borderTopColor: colors.glassBorder }]}>
      {content}
    </View>
  ) : (
    <BlurView tint={colors.blurTint} intensity={75} style={[styles.container, floating && styles.floatingContainer, { borderTopColor: colors.glassBorder }]}>
      {content}
    </BlurView>
  );
}

const styles = StyleSheet.create({
  container: {
    zIndex: 10,
    elevation: 10,
    height: 70,
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
    paddingTop: 7,
    paddingBottom: 8,
  },
  floatingContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  navRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-around" },
  navItem: { flex: 1, alignItems: "center", justifyContent: "center" },
  iconWrap: { height: 34, alignItems: "center", justifyContent: "center", position: "relative" },
  activeGlow: { position: "absolute", width: 40, height: 40, borderRadius: 20, top: -3 },
  unreadDot: { position: "absolute", top: 2, right: -5, width: 6, height: 6, borderRadius: 3 },
  navLabel: { fontSize: 10, fontWeight: "700" as const, marginTop: 2 },
});
