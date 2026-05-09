import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { CircleAlert } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import AppBottomNav from "@/components/AppBottomNav";

interface AdminLockedViewProps {
  title?: string;
  subtitle?: string;
}

export default function AdminLockedView({ title = "Admin access required", subtitle = "Ask a super admin to unlock these tools." }: AdminLockedViewProps) {
  const { colors } = useTheme();
  return (
    <View style={[styles.wrap, { backgroundColor: colors.background }]} testID="admin-locked-view">
      <View style={styles.brandWrap}>
        <AppBrandBadge />
      </View>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <CircleAlert size={24} color={colors.warning} />
        <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{subtitle}</Text>
      </View>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "center", padding: 20 },
  brandWrap: { position: "absolute", top: 18, left: 16 },
  card: { borderRadius: 22, borderWidth: 1, padding: 20, alignItems: "center" },
  title: { fontSize: 18, fontWeight: "800" as const, marginTop: 12, marginBottom: 6 },
  subtitle: { fontSize: 13, lineHeight: 19, textAlign: "center" },
});
