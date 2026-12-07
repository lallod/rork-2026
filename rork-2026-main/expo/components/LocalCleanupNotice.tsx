import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import { RefreshCw } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useTheme } from "@/contexts/ThemeContext";
import { getLocalCleanupStatus, subscribeLocalCleanupStatus } from "@/lib/privacy/localCleanupStatus";
import { retryDeviceRecoveryCleanup } from "@/lib/privacy/deviceRecoveryCleanup";

export default function LocalCleanupNotice() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const access = useAppAccess();
  const status = useSyncExternalStore(subscribeLocalCleanupStatus, getLocalCleanupStatus, () => "idle");
  const [slow, setSlow] = useState(false);
  const allowed = access.hasLoadedStoredAccess && !access.hasLiveAuthSession && !access.authUserId && !access.hasSessionRestoreError;
  const allowedRef = useRef(allowed);
  allowedRef.current = allowed;

  useEffect(() => {
    if (!allowed || status === "idle") { setSlow(false); return; }
    if (status === "pending") { setSlow(true); return; }
    const timer = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(timer);
  }, [allowed, status]);

  if (!allowed || status === "idle" || (status === "checking" && !slow)) return null;
  const busy = status === "checking";
  return (
    <View testID="local-cleanup-notice" style={[styles.notice, { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: Math.max(12, insets.bottom) }]}>
      <Text accessibilityLiveRegion="polite" style={[styles.copy, { color: colors.foreground }]}>
        {busy ? "Local cleanup is taking longer than expected. You can continue using the app."
          : "Some local cleanup could not be confirmed. Try again on this device."}
      </Text>
      <TouchableOpacity
        testID="local-cleanup-retry"
        accessibilityRole="button"
        accessibilityLabel="Retry local cleanup"
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        style={[styles.retry, { backgroundColor: colors.secondary }]}
        onPress={() => {
          if (!allowedRef.current || getLocalCleanupStatus() === "checking") return;
          void retryDeviceRecoveryCleanup();
        }}
      >
        <RefreshCw size={18} color={colors.primary} />
        <Text style={[styles.label, { color: colors.primary }]}>{busy ? "Checking..." : "Try again"}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { borderTopWidth: 1, padding: 12, gap: 8 },
  copy: { fontSize: 13, lineHeight: 19 },
  retry: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 8 },
  label: { fontSize: 13, fontWeight: "700", flexShrink: 1 },
});
