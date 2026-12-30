import React from "react";
import { View, StyleSheet } from "react-native";
import { LocalizedText as Text } from "@/components/LocalizedText";
import { MonitorCheck, ShieldCheck } from "lucide-react-native";
import { Stack } from "expo-router";
import { useTheme } from "@/contexts/ThemeContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import AppBottomNav from "@/components/AppBottomNav";

type AdminWebOnlyViewProps = {
  title?: string;
};

export default function AdminWebOnlyView({ title = "Admin dashboard" }: AdminWebOnlyViewProps) {
  const { colors } = useTheme();

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]} testID="admin-web-only-view">
      <Stack.Screen
        options={{
          headerShown: true,
          title,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
        }}
      />
      <View style={styles.brandWrap}>
        <AppBrandBadge />
      </View>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <View style={[styles.iconWrap, { backgroundColor: colors.primary + "14" }]}>
          <MonitorCheck size={28} color={colors.primary} />
        </View>
        <Text style={[styles.title, { color: colors.foreground }]}>Admin is on web only</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          Moderation, users, services, payments, and platform operations are handled in the PC dashboard.
        </Text>
        <View style={[styles.note, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
          <ShieldCheck size={16} color={colors.primary} />
          <Text style={[styles.noteText, { color: colors.foreground }]}>Mobile users cannot unlock admin tools inside the app.</Text>
        </View>
      </View>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: "center", padding: 20 },
  brandWrap: { position: "absolute", top: 18, left: 16 },
  card: { borderRadius: 20, borderWidth: 1, padding: 22, alignItems: "center" },
  iconWrap: { width: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  title: { fontSize: 20, fontWeight: "800" as const, textAlign: "center" },
  subtitle: { fontSize: 13, lineHeight: 20, textAlign: "center", marginTop: 8 },
  note: { marginTop: 16, borderWidth: 1, borderRadius: 8, padding: 12, flexDirection: "row", alignItems: "center", gap: 9 },
  noteText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: "700" as const },
});
