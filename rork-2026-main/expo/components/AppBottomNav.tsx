import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, Platform } from "react-native";
import { BlurView } from "expo-blur";
import { router } from "expo-router";
import { Bell, Heart, Home, MessageCircle, User } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";

type NavKey = "feed" | "dating" | "chat" | "alerts" | "profile";

const NAV_ITEMS: { key: NavKey; label: string; route: string; webPath: string; icon: typeof Home; hasDot?: boolean }[] = [
  { key: "feed", label: "Feed", route: "/(tabs)/(feed)", webPath: "/", icon: Home },
  { key: "dating", label: "Dating", route: "/(tabs)/swipe", webPath: "/swipe", icon: Heart },
  { key: "chat", label: "Chat", route: "/(tabs)/messages", webPath: "/messages", icon: MessageCircle, hasDot: true },
  { key: "alerts", label: "Alerts", route: "/(tabs)/notifications", webPath: "/notifications", icon: Bell, hasDot: true },
  { key: "profile", label: "Profile", route: "/(tabs)/profile", webPath: "/profile", icon: User },
];

export default function AppBottomNav({ active = "feed" }: { active?: NavKey }) {
  const { colors } = useTheme();
  const content = (
    <View style={styles.navRow}>
      {NAV_ITEMS.map((item) => {
        const focused = active === item.key;
        const Icon = item.icon;
        return (
          <TouchableOpacity
            key={item.key}
            testID={`bottom-nav-${item.key}`}
            style={styles.navItem}
            activeOpacity={0.75}
            onPress={() => {
              if (Platform.OS === "web") {
                window.location.assign(item.webPath);
                return;
              }
              router.replace(item.route as never);
            }}
          >
            <View style={styles.iconWrap}>
              {focused && <View style={[styles.activeGlow, { backgroundColor: colors.accent + "12" }]} />}
              <Icon size={22} color={focused ? colors.primary : colors.tabInactive} strokeWidth={focused ? 2.3 : 1.7} />
              {item.hasDot && <View style={[styles.unreadDot, { backgroundColor: colors.accent }]} />}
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
