import React from "react";
import { View, StyleSheet } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";

import { Stack, router } from "expo-router";
import { MapPinOff, Home } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";

export default function NotFoundScreen() {
  const { topInset } = useMobileLayout();
  const { colors } = useTheme();

  return (
    <>
      <Stack.Screen options={{ title: "Not Found", headerShown: false }} />
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <View style={[styles.brandWrap, { top: topInset + 18 }]}>
          <AppBrandBadge />
        </View>
        <View style={styles.content}>
          <View style={[styles.iconWrap, { backgroundColor: colors.accent + "14" }]}>
            <View style={[styles.iconGlow, { borderColor: colors.accent + "26" }]} />
            <MapPinOff size={40} color={colors.accent} />
          </View>
          <Text style={[styles.code, { color: colors.primary }]}>404</Text>
          <Text style={[styles.title, { color: colors.foreground }]}>Page Not Found</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {"The page you're looking for doesn't exist or has been moved."}
          </Text>
          <TouchableOpacity testID="not-found-home" accessibilityRole="button" accessibilityLabel="Go home" style={[styles.homeBtn, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={() => router.replace("/")}>
            <Home size={18} color={colors.primaryButtonText} />
            <Text style={[styles.homeBtnText, { color: colors.primaryButtonText }]}>Go Home</Text>
          </TouchableOpacity>
        </View>
        <AppBottomNav active="feed" />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: "center", alignItems: "center" },
  brandWrap: { position: "absolute", top: 18, left: 16 },
  content: { alignItems: "center", paddingHorizontal: 32 },
  iconWrap: { width: 88, height: 88, borderRadius: 44, justifyContent: "center", alignItems: "center", marginBottom: 24, position: "relative" },
  iconGlow: { position: "absolute", width: 88, height: 88, borderRadius: 44, borderWidth: 1.5 },
  code: { fontSize: 56, fontWeight: "900" as const, letterSpacing: 0, marginBottom: 4 },
  title: { fontSize: 22, fontWeight: "700" as const, marginBottom: 8 },
  subtitle: { fontSize: 14, textAlign: "center", lineHeight: 22, marginBottom: 32 },
  homeBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 28, paddingVertical: 14, borderRadius: 8 },
  homeBtnText: { fontSize: 15, fontWeight: "700" as const },
});
