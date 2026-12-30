import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { StyleSheet, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { AlertCircle, CheckCircle2 } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { subscribeAppAlerts, type AppAlertRequest } from "@/lib/ui/alerts";
import { platformShadow } from "@/lib/ui/shadows";

export default function AppAlertHost() {
  const { colors } = useTheme();
  const [queue, setQueue] = useState<AppAlertRequest[]>([]);
  const activeAlert = queue[0] ?? null;

  useEffect(() => subscribeAppAlerts((request) => {
    setQueue((items) => [...items, request]);
  }), []);

  const closeActive = useCallback(() => {
    setQueue((items) => items.slice(1));
  }, []);

  const handleConfirm = useCallback(() => {
    const onConfirm = activeAlert?.onConfirm;
    closeActive();
    onConfirm?.();
  }, [activeAlert, closeActive]);

  const copy = useMemo(() => ({
    confirmLabel: activeAlert?.confirmLabel ?? "OK",
    title: activeAlert?.title ?? "",
    message: activeAlert?.message ?? "",
  }), [activeAlert]);

  if (!activeAlert || typeof document === "undefined") {
    return null;
  }

  const isConfirm = activeAlert.kind === "confirm";
  return createPortal(
    <View style={styles.backdrop} testID="app-alert-backdrop">
      <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} accessibilityRole="button" accessibilityLabel="Dismiss alert" onPress={closeActive} />
      <View
        testID="app-alert-dialog"
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.cardBorder },
          platformShadow({ color: colors.shadowColor, offsetY: 16, radius: 30, opacity: 0.18, elevation: 12 }),
        ]}
      >
        <View style={[styles.iconWrap, { backgroundColor: isConfirm ? colors.destructive + "14" : colors.primary + "14" }]}>
          {isConfirm ? <AlertCircle size={22} color={colors.destructive} /> : <CheckCircle2 size={22} color={colors.primary} />}
        </View>
        <Text style={[styles.title, { color: colors.foreground }]}>{copy.title}</Text>
        {copy.message ? <Text style={[styles.message, { color: colors.textSecondary }]}>{copy.message}</Text> : null}
        <View style={styles.actions}>
          {isConfirm ? (
            <TouchableOpacity
              testID="app-alert-cancel"
              accessibilityRole="button"
              accessibilityLabel={activeAlert.cancelLabel ?? "Cancel"}
              style={[styles.button, styles.secondaryButton, { backgroundColor: colors.secondary }]}
              activeOpacity={0.75}
              onPress={closeActive}
            >
              <Text style={[styles.secondaryText, { color: colors.foreground }]}>{activeAlert.cancelLabel ?? "Cancel"}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            testID="app-alert-confirm"
            accessibilityRole="button"
            accessibilityLabel={copy.confirmLabel}
            style={[styles.button, styles.primaryButton, { backgroundColor: isConfirm ? colors.destructive : colors.primary }]}
            activeOpacity={0.75}
            onPress={isConfirm ? handleConfirm : closeActive}
          >
            <Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>{copy.confirmLabel}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>,
    document.body,
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: 2_147_483_647,
    alignItems: "center",
    justifyContent: "center",
    padding: 22,
    backgroundColor: "rgba(16,23,19,0.56)",
  },
  card: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    alignItems: "center",
  },
  iconWrap: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  title: { fontSize: 20, lineHeight: 27, fontWeight: "800", textAlign: "center" },
  message: { marginTop: 7, fontSize: 14, lineHeight: 20, textAlign: "center" },
  actions: { width: "100%", flexDirection: "row", gap: 10, marginTop: 20 },
  button: { minHeight: 46, borderRadius: 999, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  primaryButton: { flex: 1 },
  secondaryButton: { flex: 1 },
  primaryText: { fontSize: 14, fontWeight: "700" },
  secondaryText: { fontSize: 14, fontWeight: "700" },
});
