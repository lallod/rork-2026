import React, { useEffect, useMemo, useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Animated, Platform } from "react-native";
import { BlurView } from "expo-blur";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Svg, { Path } from "react-native-svg";
import { Bell, Heart, Home, MessageCircle, User, Sparkles } from "lucide-react-native";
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
import { platformShadow } from "@/lib/ui/shadows";

type NavKey = "feed" | "dating" | "chat" | "alerts" | "profile";

const NAV_ITEMS: { key: NavKey; label: string; route: string; icon: typeof Home; hasDot?: boolean; isPrimary?: boolean }[] = [
  { key: "feed", label: "Feed", route: "/", icon: Home },
  { key: "dating", label: "Dating", route: "/swipe", icon: Heart, isPrimary: true },
  { key: "chat", label: "Chat", route: "/messages", icon: MessageCircle, hasDot: true },
  { key: "alerts", label: "Alerts", route: "/notifications", icon: Bell, hasDot: true },
  { key: "profile", label: "Profile", route: "/profile", icon: User },
];

const USE_NATIVE_DRIVER = Platform.OS !== "web";

function ArtisticAccentLine({ colors, index }: { colors: ReturnType<typeof useTheme>["colors"]; index: number }) {
  const accentColor = index % 3 === 0 ? colors.accent : index % 3 === 1 ? colors.primary : colors.gold;
  const paths = [
    "M 15 12 Q 25 8, 35 12",
    "M 20 14 Q 30 10, 40 14",
    "M 10 10 Q 22 5, 35 10",
    "M 18 13 Q 28 7, 38 13",
    "M 12 11 Q 24 8, 33 11",
  ];
  return (
    <Svg width={55} height={18} viewBox="0 0 55 18" style={styles.accentLine}>
      <Path
        d={paths[index % paths.length]}
        stroke={accentColor}
        strokeWidth={1.2}
        strokeOpacity={0.35}
        fill="none"
        strokeLinecap="round"
      />
    </Svg>
  );
}

export default function AppBottomNav({ active = "feed", floating = true }: { active?: NavKey; floating?: boolean }) {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading } = useAppData();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);

  const glowPos = useRef(new Animated.Value(0)).current;
  const activeIndex = NAV_ITEMS.findIndex((item) => item.key === active);

  useEffect(() => {
    Animated.spring(glowPos, {
      toValue: activeIndex,
      speed: 16,
      bounciness: 6,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [activeIndex, glowPos]);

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
    [localEventAdminStateQuery.data, localEventsQuery.data],
  );
  const chatUnreadCount = useMemo(() => {
    const canShowRequester = (requesterId: string) => {
      if (isSameLiveUserId(requesterId, currentUser.id) || isSameLiveUserId(requesterId, liveCurrentUserId)) return true;
      const profile = profiles.find((item) => isSameLiveUserId(item.id, requesterId));
      return !profile || isPublicProfile(profile);
    };
    if (isLiveMode) return (liveMessageRequestsQuery.data ?? []).filter((request) => canShowRequester(request.userId)).length;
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

  const glowTranslateX = glowPos.interpolate({
    inputRange: NAV_ITEMS.map((_, i) => i),
    outputRange: NAV_ITEMS.map((_, i) => i * 68),
  });

  const pulseAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 2800, useNativeDriver: USE_NATIVE_DRIVER }),
        Animated.timing(pulseAnim, { toValue: 0, duration: 2800, useNativeDriver: USE_NATIVE_DRIVER }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim]);

  const content = (
    <View style={styles.navShell}>
      <View style={styles.artAccents}>
        {NAV_ITEMS.map((_, i) => (
          <ArtisticAccentLine key={`accent-${i}`} colors={colors} index={i} />
        ))}
      </View>

      <Animated.View
        style={[
          styles.flowingGlow,
          {
            backgroundColor: colors.accent + "18",
            transform: [{ translateX: glowTranslateX }],
          },
        ]}
      />

      <Animated.View
        style={[
          styles.flowingGlowInner,
          {
            backgroundColor: colors.accent + "0A",
            transform: [{ translateX: glowTranslateX }],
          },
        ]}
      />

      <View style={styles.navRow}>
        {NAV_ITEMS.map((item, index) => {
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
                      backgroundColor: focused ? colors.primary : colors.primary + "E0",
                    },
                    platformShadow({
                      color: colors.primary,
                      offsetY: 3,
                      radius: 12,
                      opacity: focused ? 0.35 : 0.2,
                      elevation: focused ? 6 : 3,
                    }),
                  ]}
                >
                  {focused && (
                    <Animated.View
                      style={[
                        styles.primaryGlow,
                        {
                          backgroundColor: colors.accent,
                          opacity: pulseAnim.interpolate({
                            inputRange: [0, 0.5, 1],
                            outputRange: [0.06, 0.14, 0.06],
                          }),
                        },
                      ]}
                    />
                  )}
                  <Sparkles
                    size={13}
                    color={colors.primaryButtonText}
                    style={styles.primarySparkle}
                  />
                  <Icon
                    size={20}
                    color={colors.primaryButtonText}
                    strokeWidth={2.2}
                  />
                </View>
              ) : (
                <View style={styles.iconWrap}>
                  {focused && (
                    <Animated.View
                      style={[
                        styles.activeGlow,
                        {
                          backgroundColor: colors.accent + "14",
                          opacity: pulseAnim.interpolate({
                            inputRange: [0, 0.5, 1],
                            outputRange: [0.7, 1, 0.7],
                          }),
                        },
                      ]}
                    />
                  )}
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

  return Platform.OS === "web" ? (
    <View
      style={[
        styles.container,
        floating && styles.floatingContainer,
        { backgroundColor: colors.background, borderTopColor: colors.glassBorder },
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
        { borderTopColor: colors.glassBorder },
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
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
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
  artAccents: {
    position: "absolute",
    top: -3,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "space-around",
    paddingHorizontal: 12,
    zIndex: 0,
  },
  accentLine: {
    opacity: 0.55,
  },
  flowingGlow: {
    position: "absolute",
    top: 3,
    width: 50,
    height: 50,
    borderRadius: 25,
    zIndex: 0,
  },
  flowingGlowInner: {
    position: "absolute",
    top: -4,
    width: 38,
    height: 38,
    borderRadius: 19,
    zIndex: 0,
  },
  navRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-around",
    paddingHorizontal: 4,
    flex: 1,
    paddingBottom: 2,
  },
  navItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 4,
    zIndex: 2,
  },
  navItemPrimary: {
    paddingBottom: 0,
  },
  iconWrap: {
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    marginBottom: 1,
  },
  activeGlow: {
    position: "absolute",
    width: 38,
    height: 38,
    borderRadius: 19,
    top: -3,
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
    fontSize: 9.5,
    marginTop: 2,
    letterSpacing: 0.2,
  },
  primaryActionPill: {
    width: 52,
    height: 52,
    borderRadius: 26,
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
    opacity: 0.7,
  },
  primaryGlow: {
    position: "absolute",
    width: 52,
    height: 52,
    borderRadius: 26,
  },
});
