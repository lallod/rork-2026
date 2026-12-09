import React, { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Modal, ScrollView, StyleSheet, View } from "react-native";
import { Download, FileClock, RefreshCw, Square, X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { inspectUncertainApiMessages, readUncertainApiMessageExport, stopUncertainApiMessageAttempts, type UncertainApiMessageReview } from "@/lib/messages/messageOutbox";
import { saveChatDraftDataExport } from "@/lib/messages/chatDraftDataExport";
import { formatAppDate } from "@/lib/i18n";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

export default function UncertainMessageReview({ ownerId, recipientId, active, revision, isCurrent }: {
  ownerId: string; recipientId: string; active: boolean; revision: number; isCurrent: () => boolean;
}) {
  const { colors } = useTheme(), { isRTL, language, t } = useLanguage(), insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const account = useSettingsAccount(ownerId, JSON.stringify([recipientId, active]));
  const [review, setReview] = useState<UncertainApiMessageReview | null>(null);
  const [visible, setVisible] = useState(false), [consent, setConsent] = useState(false);
  const [failed, setFailed] = useState(false), [busy, setBusy] = useState(false);
  const [stopConsent, setStopConsent] = useState(false), [stopFailed, setStopFailed] = useState(false);
  const pending = useRef(false);
  const current = useCallback(() => active && account.isCurrent() && isCurrent(), [active, account, isCurrent]);
  const load = useCallback(async () => {
    if (!current() || pending.current) return;
    pending.current = true; setBusy(true); setFailed(false); setReview(null); setConsent(false);
    setStopConsent(false); setStopFailed(false);
    try {
      const result = await inspectUncertainApiMessages(ownerId, recipientId, current);
      if (current()) setReview(result);
    } catch { if (current()) setFailed(true); }
    finally { pending.current = false; if (current()) setBusy(false); }
  }, [current, ownerId, recipientId]);
  useEffect(() => { void load(); }, [load, revision]);
  const exportFile = async () => {
    if (!current() || !review || !consent || pending.current) return;
    const selected = review;
    pending.current = true; setBusy(true); setFailed(false);
    try {
      await saveChatDraftDataExport(() => readUncertainApiMessageExport(ownerId, recipientId, selected, current), () => {
        if (!current()) throw new Error("This account is unavailable.");
      }, t("Save recovery file"), "message");
      if (current()) setConsent(false);
    } catch { if (current()) { setFailed(true); setReview(null); setConsent(false); } }
    finally { pending.current = false; if (current()) setBusy(false); }
  };
  const stopAttempts = async () => {
    if (!current() || !review || !stopConsent || pending.current || !review.items.some(item => !item.stopped)) return;
    const selected = review;
    pending.current = true; setBusy(true); setStopFailed(false);
    try {
      await stopUncertainApiMessageAttempts(ownerId, recipientId, selected, current);
      if (!current()) return;
      const updated = await inspectUncertainApiMessages(ownerId, recipientId, current);
      if (current()) { setReview(updated); setStopConsent(false); }
    } catch {
      if (current()) { setStopFailed(true); setReview(null); setStopConsent(false); setConsent(false); }
    } finally { pending.current = false; if (current()) setBusy(false); }
  };
  const close = () => { if (!pending.current) { setVisible(false); setConsent(false); setStopConsent(false); } };
  if (!current()) return null;
  if (!review && !failed && !stopFailed && !visible) return null;
  return <>
    <TouchableOpacity testID="chat-uncertain-review-open" accessibilityRole="button" disabled={busy}
      accessibilityState={{ disabled: busy, busy }} onPress={() => { Keyboard.dismiss(); setVisible(true); void load(); }}
      style={[styles.entry, { borderColor: colors.border, direction: isRTL ? "rtl" : "ltr" }]}>
      <FileClock size={18} color={colors.primary} />
      <Text style={[styles.label, { color: colors.primary }]}>Review saved messages</Text>
      {review && <Text translate={false} style={{ color: colors.mutedForeground }}>{review.items.length}</Text>}
    </TouchableOpacity>
    <Modal visible={visible} transparent animationType={reducedMotion ? "none" : "fade"} onRequestClose={close}>
      <View style={[styles.backdrop, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
        <View testID="chat-uncertain-review" accessibilityViewIsModal style={[styles.dialog, { backgroundColor: colors.card, direction: isRTL ? "rtl" : "ltr" }]}>
          <View testID="chat-uncertain-review-header" style={[styles.header, { backgroundColor: colors.card }]}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>Review saved messages</Text>
            <TouchableOpacity testID="chat-uncertain-review-reload" accessibilityRole="button" accessibilityLabel="Reload saved messages"
              disabled={busy} accessibilityState={{ disabled: busy, busy }} onPress={() => { void load(); }} style={styles.icon}>
              <RefreshCw size={19} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity testID="chat-uncertain-review-close" accessibilityRole="button" accessibilityLabel="Close"
              disabled={busy} accessibilityState={{ disabled: busy }} onPress={close} style={styles.icon}><X size={20} color={colors.foreground} /></TouchableOpacity>
          </View>
          <ScrollView testID="chat-uncertain-review-scroll" style={styles.list} keyboardShouldPersistTaps="handled">
            {busy && <Text style={[styles.hint, { color: colors.mutedForeground }]}>Loading...</Text>}
            {failed && <Text testID="chat-uncertain-review-error" accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>Could not review saved messages. Nothing was changed. Reload to try again.</Text>}
            {stopFailed && <Text testID="chat-uncertain-stop-error" accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>Could not confirm whether attempts were stopped. Reload to check. Your messages were kept.</Text>}
            {!busy && !failed && !stopFailed && !review && <Text style={[styles.hint, { color: colors.foreground }]}>No older messages need review.</Text>}
            {review && <>
              <Text style={[styles.hint, { color: colors.foreground }]}>Delivery is unknown. These messages may already have arrived. They will not be sent again automatically.</Text>
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>Your current draft will not change.</Text>
              {review.items.map(item => <View key={item.clientMessageId} testID="chat-uncertain-review-item" style={[styles.message, { borderColor: colors.border }]}>
                <Text style={[styles.label, { color: colors.foreground }]}>Delivery unknown</Text>
                {item.stopped && <Text testID="chat-uncertain-stopped" style={[styles.label, { color: colors.primary }]}>Attempt stopped on this device</Text>}
                <Text translate={false} style={[styles.hint, { color: colors.mutedForeground }]}>{formatAppDate(item.createdAt, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }, language)}</Text>
                <Text translate={false} selectable style={[styles.body, { color: colors.foreground }]}>{item.text}</Text>
                {item.attachment && <Text style={[styles.hint, { color: colors.mutedForeground }]}>Includes an attachment</Text>}
                {item.sharedContent && <Text style={[styles.hint, { color: colors.mutedForeground }]}>Includes shared content</Text>}
              </View>)}
              {!stopConsent && (consent ? <View testID="chat-uncertain-export-consent" style={styles.privacy}>
                <Text style={[styles.label, { color: colors.foreground }]}>Private recovery file</Text>
                <Text style={[styles.hint, { color: colors.foreground }]}>This file contains saved messages, account details and attachment references for this conversation. Keep it private.</Text>
                <Text style={[styles.hint, { color: colors.mutedForeground }]}>Saving a file does not confirm delivery or unlock sending. It cannot be imported. Copies outside the app are not removed when you delete your account.</Text>
                <TouchableOpacity testID="chat-uncertain-export-confirm" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy, busy }}
                  onPress={() => { void exportFile(); }} style={styles.action}><Download size={18} color={colors.primary} /><Text style={[styles.label, { color: colors.primary }]}>Save recovery file</Text></TouchableOpacity>
                <TouchableOpacity testID="chat-uncertain-export-cancel" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }}
                  onPress={() => setConsent(false)} style={styles.action}><Text style={[styles.label, { color: colors.foreground }]}>Cancel</Text></TouchableOpacity>
              </View> : <TouchableOpacity testID="chat-uncertain-export-open" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }}
                onPress={() => setConsent(true)} style={styles.action}><Download size={18} color={colors.primary} /><Text style={[styles.label, { color: colors.primary }]}>Recovery file</Text></TouchableOpacity>)}
              {!consent && review.items.some(item => !item.stopped) && (stopConsent ? <View testID="chat-uncertain-stop-consent" style={styles.privacy}>
                <Text style={[styles.label, { color: colors.foreground }]}>Stop these old attempts?</Text>
                <Text style={[styles.hint, { color: colors.foreground }]}>This stops retries on this device only. It does not recall messages or confirm delivery. The original messages stay saved here without an automatic expiry.</Text>
                <Text style={[styles.hint, { color: colors.mutedForeground }]}>Your draft stays unchanged. Identical content remains blocked to prevent duplicates. Write a different message to continue. You can save a private recovery file before stopping.</Text>
                <TouchableOpacity testID="chat-uncertain-stop-confirm" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy, busy }}
                  onPress={() => { void stopAttempts(); }} style={styles.action}><Square size={18} color={colors.destructive} /><Text style={[styles.label, { color: colors.destructive }]}>Stop old attempts</Text></TouchableOpacity>
                <TouchableOpacity testID="chat-uncertain-stop-cancel" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }}
                  onPress={() => setStopConsent(false)} style={styles.action}><Text style={[styles.label, { color: colors.foreground }]}>Cancel</Text></TouchableOpacity>
              </View> : <TouchableOpacity testID="chat-uncertain-stop-open" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }}
                onPress={() => setStopConsent(true)} style={styles.action}><Square size={18} color={colors.destructive} /><Text style={[styles.label, { color: colors.destructive }]}>Stop old attempts</Text></TouchableOpacity>)}
            </>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  entry: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  backdrop: { flex: 1, justifyContent: "center", paddingHorizontal: 12, backgroundColor: "rgba(0,0,0,0.45)" },
  dialog: { width: "100%", maxWidth: 480, maxHeight: "90%", alignSelf: "center", borderRadius: 8, padding: 12, overflow: "hidden" },
  header: { flexDirection: "row", flexShrink: 0, alignItems: "center", gap: 4 },
  title: { flex: 1, minWidth: 0, fontSize: 17, lineHeight: 24, fontWeight: "700" },
  icon: { width: 48, height: 48, flexShrink: 0, alignItems: "center", justifyContent: "center" },
  list: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  label: { flexShrink: 1, fontSize: 13, lineHeight: 20, fontWeight: "600" },
  hint: { fontSize: 13, lineHeight: 20, paddingVertical: 4 },
  body: { fontSize: 14, lineHeight: 22 },
  message: { paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, gap: 4 },
  privacy: { gap: 4 },
  action: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
});
