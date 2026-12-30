import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useIsFocused } from "expo-router";
import { Eye, Trash2, X } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { formatAppNumber } from "@/lib/i18n";
import { useMessageForeground } from "@/lib/messages/useMessageForeground";
import type { SettingsAccount } from "@/lib/settings/useSettingsAccount";
import { LocalModerationStorageError, reviewLocalModerationCleanup, type LocalModerationCleanupReview } from "@/lib/moderation/localModeration";
import { LocalMessageRequestError, reviewCompletedLocalMessageRequests } from "@/lib/messages/localRequests";
import { toLiveUserId } from "@/lib/api/userIds";

type CleanupKind = "moderation" | "messages";
const cleanupCopy = {
  moderation: {
    title: "Saved demo requests",
    scope: "Remove this demo account's saved reports, verification requests, and deletion requests from this device only. Profiles, messages, other accounts, and older unlinked data are kept.",
    count: "{count} saved demo requests",
    success: "Saved demo requests removed from this device. Your account and messages are unchanged.",
    empty: "No saved demo requests to remove.",
    failure: "Could not check or remove demo requests. Review the saved requests again.",
    warning: "This cannot be undone. Nothing will be sent to administrators.",
    open: "Review saved requests", confirm: "Remove saved requests",
    root: "demo-request-cleanup", prefix: "demo-cleanup",
  },
  messages: {
    title: "Completed demo message requests",
    scope: "Remove accepted and declined demo requests from this device. Conversations, drafts, pending requests, other accounts, and older unlinked data are kept.",
    count: "{count} completed demo message requests",
    success: "Completed demo requests removed. Your conversations and pending requests are unchanged.",
    empty: "No completed demo message requests to remove.",
    failure: "Could not review or remove completed requests. Try reviewing them again.",
    warning: "This removes only the saved request decisions and cannot be undone. Accepted conversations stay available.",
    open: "Review completed requests", confirm: "Remove completed requests",
    root: "demo-message-cleanup", prefix: "demo-message-cleanup",
  },
} as const;

export default function DemoRequestCleanup({ account }: { account: SettingsAccount }) {
  const focused = useIsFocused();
  const foreground = useMessageForeground();
  if (account.mode !== "local" || !focused || !foreground.active) return null;
  return <>{(["moderation", "messages"] as const).map(kind => <CleanupSession key={JSON.stringify([account.userId, foreground.revision, kind])} account={account} foreground={foreground} kind={kind} />)}</>;
}

function CleanupSession({ account, foreground, kind }: { account: SettingsAccount; foreground: ReturnType<typeof useMessageForeground>; kind: CleanupKind }) {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const copy = cleanupCopy[kind];
  const mounted = useRef(true);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<LocalModerationCleanupReview | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const isCurrent = () => mounted.current && account.mode === "local" && account.isCurrent() && foreground.isCurrent();

  async function run(remove: boolean) {
    if (!isCurrent() || pending.current || (remove && !review)) return;
    pending.current = true;
    setBusy(true);
    setNotice(null);
    const confirmed = review;
    setReview(null);
    try {
      if (remove && confirmed) {
        await confirmed.clear();
        if (isCurrent()) setNotice({ error: false, text: copy.success });
      } else {
        const next = kind === "messages"
          ? await reviewCompletedLocalMessageRequests(toLiveUserId(account.userId), isCurrent)
          : await reviewLocalModerationCleanup(account.userId, isCurrent);
        if (!isCurrent()) return;
        if (next.count === 0) setNotice({ error: false, text: copy.empty });
        else setReview(next);
      }
    } catch (error) {
      if (isCurrent()) setNotice({ error: true, text: error instanceof LocalModerationStorageError || error instanceof LocalMessageRequestError ? error.message : copy.failure });
    } finally {
      pending.current = false;
      if (isCurrent()) setBusy(false);
    }
  }

  return (
    <View testID={copy.root} style={[styles.section, { borderColor: colors.cardBorder }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{copy.title}</Text>
      <Text style={[styles.body, { color: colors.mutedForeground }]}>{copy.scope}</Text>
      {notice ? <Text testID={`${copy.prefix}-notice`} accessibilityRole={notice.error ? "alert" : undefined} accessibilityLiveRegion="polite" style={[styles.body, { color: notice.error ? colors.destructive : colors.primary }]}>{notice.text}</Text> : null}
      {review ? (
        <View testID={`${copy.prefix}-review`} style={styles.review}>
          <Text accessibilityLiveRegion="polite" style={[styles.title, { color: colors.foreground }]}>{t(copy.count, { count: formatAppNumber(review.count, {}, language) })}</Text>
          <Text style={[styles.body, { color: colors.mutedForeground }]}>{copy.warning}</Text>
          <View style={styles.actions}>
            <TouchableOpacity testID={`${copy.prefix}-cancel`} accessibilityRole="button" accessibilityLabel="Keep requests" onPress={() => setReview(null)} style={[styles.button, { borderColor: colors.cardBorder }]}>
              <X size={18} color={colors.foreground} /><Text style={[styles.buttonText, { color: colors.foreground }]}>Keep requests</Text>
            </TouchableOpacity>
            <TouchableOpacity testID={`${copy.prefix}-confirm`} accessibilityRole="button" accessibilityLabel={copy.confirm} onPress={() => void run(true)} style={[styles.button, { borderColor: colors.destructive, backgroundColor: colors.destructive + "10" }]}>
              <Trash2 size={18} color={colors.destructive} /><Text style={[styles.buttonText, { color: colors.destructive }]}>{copy.confirm}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity testID={`${copy.prefix}-open`} accessibilityRole="button" accessibilityLabel={copy.open} accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void run(false)} style={[styles.button, { borderColor: colors.cardBorder, opacity: busy ? 0.6 : 1 }]}>
          <Eye size={18} color={colors.primary} /><Text style={[styles.buttonText, { color: colors.primary }]}>{busy ? "Working..." : copy.open}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 16, gap: 12 },
  title: { fontSize: 15, lineHeight: 22, fontWeight: "700" },
  body: { fontSize: 14, lineHeight: 21 },
  review: { gap: 10 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  button: { minHeight: 48, borderWidth: 1, borderRadius: 999, paddingVertical: 12, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, flexShrink: 1 },
  buttonText: { fontSize: 14, lineHeight: 20, fontWeight: "600", flexShrink: 1 },
});
