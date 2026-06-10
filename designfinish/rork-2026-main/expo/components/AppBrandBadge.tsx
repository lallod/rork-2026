import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Compass } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";

export default function AppBrandBadge() {
  const { colors } = useTheme();
  return (
    <View style={[styles.logoBadge, { backgroundColor: colors.primary + "1A" }]}>
      <Compass size={14} color={colors.primary} />
      <Text style={[styles.logoBadgeText, { color: colors.primary }]}>KurdLove</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  logoBadge: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  logoBadgeText: { fontSize: 12, fontWeight: "700" as const, letterSpacing: 0.1 },
});
