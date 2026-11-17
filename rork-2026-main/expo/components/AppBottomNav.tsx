import React, { useMemo } from "react";
import { View, StyleSheet, Platform } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";

import { BlurView } from "expo-blur";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Bell, Heart, Home, MessageCircle, User, Sparkles } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { fetchLiveMessageRequests } from "@/lib/api/social";
import { fetchLiveNotifications } from "@/lib/api/notifications";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalEventVisibilityState } from "@/lib/events/localEventVisibilityState";
import { applyLocalEventVisibilityState } from "@/lib/events/publicEventVisibility";
import { fetchLocalMessageRequests } from "@/lib/messages/localRequests";
import { fetchLocalNotifications } from "@/lib/notifications/localNotifications";
import { isNotificationVisible } from "@/lib/notifications/visibility";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { isProfileHiddenOrBlocked } from "@/lib/safety/profileVisibility";

type NavKey = "feed" | "dating" | "chat" | "alerts" | "profile";

const NAV_ITEMS: { key: NavKey; label: string; route: string; icon: typeof Home; hasDot?: boolean; isPrimary?: boolean }[] = [
  { key: "feed", label: "Feed", route: "/", icon: Home },
  { key: "dating", label: "Dating", route: "/swipe", icon: Heart, isPrimary: true },
  { key: "chat", label: "Chat", route: "/messages", icon: MessageCircle, hasDot: true },
  { key: "alerts", label: "Alerts", route: "/notifications", icon: Bell, hasDot: true },
  { key: "profile", label: "Profile", route: "/profile", icon: User },
];

export default function AppBottomNav({ active = "feed", floating = true }: { active?: NavKey; floating?: boolean }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { bottomInset, bottomNavHeight, keyboardVisible } = useMobileLayout();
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
    initialData: [],
    refetchOnMount: "always",
  });
  const localEventsWithVisibilityState = useMemo(
    () => applyLocalEventVisibilityState(localEventsQuery.data ?? [], localEventVisibilityStateQuery.data),
    [localEventVisibilityStateQuery.data, localEventsQuery.data],
  );
  const chatUnreadCount = useMemo(() => {
    const hiddenProfileIds = preferencesQuery.data?.hiddenProfileIds ?? [];
    const blockedProfileIds = preferencesQuery.data?.blockedProfileIds ?? [];
    const canShowRequester = (requesterId: string) => {
      if (isSameLiveUserId(requesterId, currentUser.id) || isSameLiveUserId(requesterId, liveCurrentUserId)) return true;
      if (isLiveMode) return !isProfileHiddenOrBlocked(requesterId, hiddenProfileIds, blockedProfileIds);
      const profile = profiles.find((item) => isSameLiveUserId(item.id, requesterId));
      return Boolean(profile && isPublicProfile(profile));
    };
    if (isLiveMode) return (liveMessageRequestsQuery.data ?? []).filter((request) => canShowRequester(request.userId)).length;
    return (localMessageRequestsQuery.data ?? []).filter((request) => canShowRequester(request.requesterId)).length;
  }, [currentUser.id, isLiveMode, liveCurrentUserId, liveMessageRequestsQuery.data, localMessageRequestsQuery.data, preferencesQuery.data?.blockedProfileIds, preferencesQuery.data?.hiddenProfileIds, profiles]);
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
        posts: [],
        questions: [],
        events: isLiveMode ? [] : localEventsWithVisibilityState,
        hiddenProfileIds,
        blockedProfileIds,
        isLiveMode,
        isLocalEventVisibilityStateLoading: localEventVisibilityStateQuery.isLoading,
      })
    )).length;
  }, [currentUser.id, isLiveMode, liveCurrentUserId, liveNotificationsQuery.data, localEventVisibilityStateQuery.isLoading, localEventsWithVisibilityState, localNotificationsQuery.data, preferencesQuery.data?.blockedProfileIds, preferencesQuery.data?.hiddenProfileIds, profiles]);

  const content = (
    <View style={styles.navShell}>
      <View accessibilityRole="tablist" accessibilityLabel={t("Primary navigation")} style={styles.navRow}>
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
              style={[
                styles.navItem,
                item.isPrimary && styles.navItemPrimary,
              ]}
              activeOpacity={0.7}
              onPress={() => router.replace(item.route as never)}
            >
              {item.isPrimary ? (
                <View
                  style={[
                    styles.primaryActionPill,
                    {
                      backgroundColor: focused ? colors.primary : colors.secondary,
                      borderColor: focused ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Sparkles
                    size={13}
                    color={focused ? colors.primaryButtonText : colors.tabInactive}
                    style={styles.primarySparkle}
                  />
                  <Icon
                    size={20}
                    color={focused ? colors.primaryButtonText : colors.tabInactive}
                    strokeWidth={focused ? 2.4 : 1.8}
                  />
                </View>
              ) : (
                <View style={styles.iconWrap}>
                  <Icon
                    size={21}
                    color={focused ? colors.primary : colors.tabInactive}
                    strokeWidth={focused ? 2.4 : 1.7}
                  />
                  {item.hasDot && unreadCount > 0 && (
                    <View
                      testID={`bottom-nav-${item.key}-unread-dot`}
                      style={[styles.unreadBadge, { backgroundColor: colors.accent }]}
                    >
                      <Text style={styles.unreadBadgeText}>
                        {unreadCount > 9 ? "9+" : unreadCount}
                      </Text>
                    </View>
                  )}
                </View>
              )}
              {!item.isPrimary && (
                <Text
                  numberOfLines={2}
                  maxFontSizeMultiplier={2}
                  style={[
                    styles.navLabel,
                    {
                      color: focused ? colors.primary : colors.tabInactive,
                      fontWeight: focused ? "800" as const : "600" as const,
                    },
                  ]}
                >
                  {item.label}
                </Text>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  if (keyboardVisible) return null;

  return Platform.OS === "web" ? (
    <View
      style={[
        styles.container,
        floating && styles.floatingContainer,
        { backgroundColor: colors.background, borderTopColor: colors.glassBorder, height: "auto", minHeight: bottomNavHeight },
      ]}
    >
      {content}
    </View>
  ) : (
    <BlurView
      tint={colors.blurTint}
      intensity={80}
      style={[
        styles.container,
        floating && styles.floatingContainer,
        { borderTopColor: colors.glassBorder, height: bottomNavHeight, paddingBottom: bottomInset },
      ]}
    >
      {content}
    </BlurView>
  );
}

const styles = StyleSheet.create({
  container: {
    zIndex: 10,
    elevation: 10,
    height: 74,
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    overflow: "hidden",
    paddingTop: 4,
  },
  floatingContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  navShell: {
    flex: 1,
    position: "relative",
  },
  navRow: {
    flexDirection: "row",
    alignItems: "stretch",
    justifyContent: "space-around",
    paddingHorizontal: 4,
    flex: 1,
    paddingBottom: 2,
  },
  navItem: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "flex-start",
    paddingBottom: 4,
    zIndex: 2,
  },
  navItemPrimary: {
    paddingBottom: 0,
    justifyContent: "center",
  },
  iconWrap: {
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    marginBottom: 1,
  },
  unreadBadge: {
    position: "absolute",
    top: -2,
    right: -8,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  unreadBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "800" as const,
  },
  navLabel: {
    width: "100%",
    textAlign: "center",
    minHeight: 32,
    fontSize: 9.5,
    lineHeight: 16,
    marginTop: 2,
    letterSpacing: 0,
  },
  primaryActionPill: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
    position: "relative",
    overflow: "hidden",
  },
  primarySparkle: {
    position: "absolute",
    top: 6,
    right: 8,
    opacity: 0.72,
  },
});
