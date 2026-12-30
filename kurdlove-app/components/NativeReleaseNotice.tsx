import React, { useEffect, useRef, useState } from 'react';
import { AppState, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Download, RefreshCw, Settings } from 'lucide-react-native';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import { useTheme } from '@/contexts/ThemeContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useReducedMotion } from '@/contexts/MotionPreferenceContext';
import { useAppAccess } from '@/contexts/AppAccessContext';
import { createDeviceNativeReleaseMonitor } from '@/lib/release/nativeReleaseDevice';
import type { NativeReleaseResult } from '@/lib/release/nativeReleaseClient';

export default function NativeReleaseNotice() {
  const { colors } = useTheme();
  const { isRTL } = useLanguage();
  const reducedMotion = useReducedMotion();
  const { dataSourceMode, hasLoadedStoredAccess, hasLiveAuthSession, requiresLegalConsent } = useAppAccess();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const [result, setResult] = useState<NativeReleaseResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkFailed, setLinkFailed] = useState(false);
  const monitor = useRef<ReturnType<typeof createDeviceNativeReleaseMonitor>>(null);
  const turn = useRef(0);
  const opening = useRef(false);

  useEffect(() => {
    const runtime = createDeviceNativeReleaseMonitor(value => {
      turn.current += 1;
      setResult(value);
      setLinkFailed(false);
    });
    if (!runtime) return;
    monitor.current = runtime;
    runtime.setActive(AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', state => runtime.setActive(state === 'active'));
    return () => {
      turn.current += 1;
      monitor.current = null;
      runtime.stop();
      subscription.remove();
    };
  }, []);

  const decision = result?.decision;
  // Account recovery, consent and account-management routes remain reachable.
  const excluded = ['/welcome', '/auth', '/legal-consent', '/profile/settings', '/settings-detail', '/report', '/safety'].includes(pathname);
  if (excluded || !decision || !('updateUrl' in decision)) return null;
  const required = decision.status === 'update-required';
  // A public notice must not mount account screens before access is verified.
  const canOpenAccount = hasLoadedStoredAccess && dataSourceMode === 'live' && hasLiveAuthSession;
  const accountDestination = !canOpenAccount ? '/auth' : requiresLegalConsent ? '/legal-consent' : '/profile/settings';
  const canDismiss = !required || linkFailed;
  const dismiss = () => { if (canDismiss) monitor.current?.dismiss(); };
  const open = async () => {
    if (opening.current || !monitor.current) return;
    const generation = turn.current;
    opening.current = true;
    setBusy(true);
    try {
      const opened = await monitor.current.openUpdate();
      if (generation === turn.current && monitor.current) setLinkFailed(!opened);
    } finally {
      opening.current = false;
      if (monitor.current) setBusy(false);
    }
  };

  return (
    <Modal transparent visible animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={dismiss} statusBarTranslucent>
      <View style={[styles.backdrop, { paddingTop: Math.max(20, insets.top), paddingBottom: Math.max(20, insets.bottom) }]}>
        <View accessibilityViewIsModal testID="native-release-notice" style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ScrollView contentContainerStyle={styles.content} bounces={false}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
              {required ? 'Update required' : 'Update available'}
            </Text>
            <Text style={[styles.copy, { color: colors.mutedForeground }]}>
              {required ? 'A newer version of KurdLove is required.' : 'A new version of KurdLove is available.'}
            </Text>
            {linkFailed && <Text accessibilityLiveRegion="polite" style={[styles.copy, { color: colors.foreground }]}>
              Could not open the update. You can continue and try again later.
            </Text>}
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Update app" testID="native-release-open"
              accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void open()}
              style={[styles.button, { backgroundColor: colors.primary, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <Download size={20} color={colors.primaryButtonText} />
              <Text style={[styles.buttonText, { color: colors.primaryButtonText }]}>Update app</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Check again" testID="native-release-retry"
              accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => monitor.current?.refresh()}
              style={[styles.button, { backgroundColor: colors.secondary, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <RefreshCw size={18} color={colors.foreground} />
              <Text style={[styles.buttonText, { color: colors.foreground }]}>Check again</Text>
            </TouchableOpacity>
            {canDismiss && <TouchableOpacity accessibilityRole="button" accessibilityLabel={linkFailed ? 'Continue' : 'Not now'}
              testID="native-release-dismiss" onPress={dismiss} style={styles.button}>
              <Text style={[styles.buttonText, { color: colors.mutedForeground }]}>{linkFailed ? 'Continue' : 'Not now'}</Text>
            </TouchableOpacity>}
            {required && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Account settings" testID="native-release-settings"
              onPress={() => router.push(accountDestination)} style={[styles.button, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
              <Settings size={18} color={colors.mutedForeground} />
              <Text style={[styles.buttonText, { color: colors.mutedForeground }]}>Account settings</Text>
            </TouchableOpacity>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
  panel: { width: '100%', maxWidth: 420, maxHeight: '100%', borderRadius: 8, borderWidth: 1, overflow: 'hidden' },
  content: { padding: 20, gap: 12 },
  title: { fontSize: 20, lineHeight: 28, fontWeight: '700' },
  copy: { fontSize: 15, lineHeight: 23 },
  button: { minHeight: 48, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 999, alignItems: 'center', justifyContent: 'center', gap: 10 },
  buttonText: { fontSize: 15, lineHeight: 22, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
});
