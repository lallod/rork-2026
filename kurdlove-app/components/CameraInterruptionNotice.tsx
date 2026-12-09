import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";
import { RefreshCw, X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { acknowledgeCameraInterruption, readInterruptedCameraSession, subscribeCameraInterruption, type InterruptedCameraSession } from "@/lib/media/cameraInterruption";

export default function CameraInterruptionNotice() {
  const access = useAppAccess();
  const account = useSettingsAccount(access.authUserId ?? "", access.dataSourceMode);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const enabled = Platform.OS === "android" && access.hasLoadedStoredAccess && access.hasLiveAuthSession
    && !access.hasSessionRestoreError && !access.requiresLegalConsent && Boolean(access.authUserId);
  const [state, setState] = useState<{ account: typeof account; session: InterruptedCameraSession | null; failed: boolean; busy: boolean } | null>(null);
  const dismissing = useRef(false);
  const check = useCallback(async () => {
    if (!enabled || !account.isCurrent() || AppState.currentState !== "active") return;
    try {
      const session = await readInterruptedCameraSession(account);
      if (account.isCurrent()) setState(session ? { account, session, failed: false, busy: false } : null);
    } catch {
      if (account.isCurrent()) setState({ account, session: null, failed: true, busy: false });
    }
  }, [account, enabled]);
  useEffect(() => {
    void check();
    const unsubscribe = subscribeCameraInterruption(() => { void check(); });
    const subscription = AppState.addEventListener("change", value => { if (value === "active") void check(); });
    return () => { subscription.remove(); unsubscribe(); };
  }, [check]);

  if (!enabled || state?.account !== account) return null;
  const close = async () => {
    if (!account.isCurrent() || state.busy || dismissing.current) return;
    dismissing.current = true;
    setState({ ...state, busy: true });
    try {
      if (state.session) await acknowledgeCameraInterruption(account, state.session);
      await check();
    } catch {
      if (account.isCurrent()) setState({ ...state, failed: true, busy: false });
    } finally { dismissing.current = false; }
  };
  const Icon = state.failed ? RefreshCw : X;
  return (
    <View testID="camera-interruption-notice" style={[styles.notice, { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: Math.max(12, insets.bottom) }]}>
      <View style={styles.copy}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
          {state.session ? "Camera session interrupted" : "Camera status unavailable"}
        </Text>
        <Text accessibilityLiveRegion="polite" style={[styles.message, { color: colors.foreground }]}>
          {state.failed ? "Could not check the camera session. Try again."
            : "Your previous camera session was interrupted. Check your draft and take or choose a photo again if needed. Nothing was posted automatically."}
        </Text>
      </View>
      <TouchableOpacity testID="camera-interruption-dismiss" accessibilityRole="button"
        accessibilityLabel={state.failed ? "Try again" : "Dismiss camera notice"}
        accessibilityState={{ disabled: state.busy, busy: state.busy }} disabled={state.busy}
        style={[styles.action, { backgroundColor: colors.secondary }]} onPress={() => void close()}>
        <Icon size={20} color={colors.primary} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { borderTopWidth: 1, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  title: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  message: { fontSize: 13, lineHeight: 19 },
  action: { width: 48, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 8 },
});
