import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { CircleAlert, ShieldCheck } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { ADMIN_PREVIEW_UNLOCK_ENABLED } from "@/constants/access-control";
import AppBrandBadge from "@/components/AppBrandBadge";
import AppBottomNav from "@/components/AppBottomNav";

interface AdminLockedViewProps {
  title?: string;
  subtitle?: string;
  loading?: boolean;
}

export default function AdminLockedView({ title = "Admin access required", subtitle = "Ask a super admin to unlock these tools.", loading = false }: AdminLockedViewProps) {
  const { colors } = useTheme();
  const { dataSourceMode, setRole } = useAppAccess();
  const canEnablePreview = ADMIN_PREVIEW_UNLOCK_ENABLED && dataSourceMode !== "live";

  const enablePreview = () => {
    setRole("super_admin");
  };

  return (
    <View style={[styles.wrap, { backgroundColor: colors.background }]} testID="admin-locked-view">
      <View style={styles.brandWrap}>
        <AppBrandBadge />
      </View>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        {loading ? <ShieldCheck size={24} color={colors.primary} /> : <CircleAlert size={24} color={colors.warning} />}
        <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{subtitle}</Text>
        {canEnablePreview && !loading ? (
          <TouchableOpacity testID="admin-preview-unlock" accessibilityRole="button" accessibilityLabel="Unlock admin tools" style={[styles.previewButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={enablePreview}>
            <ShieldCheck size={16} color={colors.primaryButtonText} />
            <Text style={[styles.previewButtonText, { color: colors.primaryButtonText }]}>Unlock admin tools</Text>
          </TouchableOpacity>
        ) : null}
        {canEnablePreview && !loading ? (
          <Text style={[styles.previewNote, { color: colors.mutedForeground }]}>Admin access is restricted and must be assigned by a super admin.</Text>
        ) : null}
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
  previewButton: { marginTop: 14, minHeight: 42, borderRadius: 21, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  previewButtonText: { fontSize: 13, fontWeight: "900" as const },
  previewNote: { fontSize: 11, lineHeight: 16, textAlign: "center", marginTop: 9 },
});
