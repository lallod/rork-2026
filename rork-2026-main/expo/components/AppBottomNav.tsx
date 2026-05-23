import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, Platform } from "react-native";
import { BlurView } from "expo-blur";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Bell, Heart, Home, MessageCircle, User } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { fetchLiveMessageRequests } from "@/lib/api/social";
import { fetchLiveNotifications } from "@/lib/api/notifications";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalMessageRequests } from "@/lib/messages/localRequests";
import { mockMessageRequests } from "@/mocks/messageRequests";
import { fetchLocalNotifications } from "@/lib/notifications/localNotifications";
import { mockNotifications } from "@/mocks/notifications";

type NavKey = "feed" | "dating" | "chat" | "alerts" | "profile";

const NAV_ITEMS: { key: NavKey; label: string; route: string; icon: typeof Home; hasDot?: boolean }[] = [
  { key: "feed", label: "Feed", route: "/", icon: Home },
  { key: "dating", label: "Dating", route: "/swipe", icon: Heart },
  { key: "chat", label: "Chat", route: "/messages", icon: MessageCircle, hasDot: true },
  { key: "alerts", label: "Alerts", route: "/notifications", icon: Bell, hasDot: true },
  { key: "profile", label: "Profile", route: "/profile", icon: User },
];

export default function AppBottomNav({ active = "feed" }: { active?: NavKey }) {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const liveMessageRequestsQuery = useQuery({
    queryKey: queryKeys.messages.requests(liveCurrentUserId),
    queryFn: () => fetchLiveMessageRequests(liveCurrentUserId),
    enabled: isLiveMode,
    staleTime: 15_000,
  });
  const localMessageRequestsQuery = useQuery({
    queryKey: queryKeys.messages.localRequests(liveCurrentUserId),
    queryFn: () => fetchLocalMessageRequests(liveCurrentUserId),
    initialData: mockMessageRequests,
    refetchOnMount: "always",
  });
  const liveNotificationsQuery = useQuery({
    queryKey: queryKeys.notifications.live(liveCurrentUserId),
    queryFn: () => fetchLiveNotifications(liveCurrentUserId),
    enabled: isLiveMode,
    staleTime: 15_000,
  });
  const localNotificationsQuery = useQuery({
    queryKey: queryKeys.notifications.local(liveCurrentUserId),
    queryFn: () => fetchLocalNotifications(liveCurrentUserId),
    initialData: mockNotifications,
    refetchOnMount: "always",
  });
  const chatUnreadCount = isLiveMode ? (liveMessageRequestsQuery.data?.length ?? 0) : localMessageRequestsQuery.data.length;
  const alertsUnreadCount = isLiveMode
    ? (liveNotificationsQuery.data?.filter((notification) => !notification.read).length ?? 0)
    : localNotificationsQuery.data.filter((notification) => !notification.read).length;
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
    <View style={[styles.container, { backgroundColor: colors.glass, borderTopColor: colors.glassBorder }]}>
      {content}
    </View>
  ) : (
    <BlurView tint={colors.blurTint} intensity={75} style={[styles.container, { borderTopColor: colors.glassBorder }]}>
      {content}
    </BlurView>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
    elevation: 10,
    height: 70,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
    paddingTop: 7,
    paddingBottom: 8,
  },
  navRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-around" },
  navItem: { flex: 1, alignItems: "center", justifyContent: "center" },
  iconWrap: { height: 34, alignItems: "center", justifyContent: "center", position: "relative" },
  activeGlow: { position: "absolute", width: 40, height: 40, borderRadius: 20, top: -3 },
  unreadDot: { position: "absolute", top: 2, right: -5, width: 6, height: 6, borderRadius: 3 },
  navLabel: { fontSize: 10, fontWeight: "700" as const, marginTop: 2 },
});
