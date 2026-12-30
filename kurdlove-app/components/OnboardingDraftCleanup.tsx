import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useIsFocused } from "expo-router";
import { Eye, Trash2, X } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { formatAppDate } from "@/lib/i18n";
import { useMessageForeground } from "@/lib/messages/useMessageForeground";
import type { SettingsAccount } from "@/lib/settings/useSettingsAccount";
import { reviewOnboardingDraft, type OnboardingDraftReview } from "@/lib/onboarding/onboardingDraft";

type CleanupProps = { account: SettingsAccount; compact?: boolean; onCleared?: () => void };

export default function OnboardingDraftCleanup({ account, compact = false, onCleared }: CleanupProps) {
  const focused = useIsFocused();
  const foreground = useMessageForeground();
  if (!account.userId || !focused || !foreground.active) return null;
  return <CleanupSession key={JSON.stringify([account.mode, account.userId, foreground.revision])} account={account} foreground={foreground} compact={compact} onCleared={onCleared} />;
}

function CleanupSession({ account, foreground, compact, onCleared }: CleanupProps & { foreground: ReturnType<typeof useMessageForeground> }) {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const mounted = useRef(true);
  const pending = useRef(false);
  const generation = useRef(0);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<OnboardingDraftReview | null>(null);
  const [legacy, setLegacy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  useEffect(() => {
    // Keep the counter object, not a value snapshot: cleanup invalidates the latest operation.
    const generationRef = generation;
    mounted.current = true;
    return () => {
      mounted.current = false;
      generationRef.current++;
    };
  }, []);
  const scopeCurrent = () => mounted.current && account.isCurrent() && foreground.isCurrent();

  function cancel() {
    generation.current++;
    setReview(null);
  }

  async function run(remove: boolean) {
    if (!scopeCurrent() || pending.current || (remove && !review)) return;
    if (!remove) generation.current++;
    const token = generation.current;
    const isCurrent = () => scopeCurrent() && generation.current === token;
    const confirmed = review;
    pending.current = true;
    setBusy(true);
    setReview(null);
    setNotice(null);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const operation = remove && confirmed ? confirmed.clear().then(() => null)
        : reviewOnboardingDraft({ ...account, isCurrent });
      const next = await Promise.race([
        operation,
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("Profile draft cleanup timed out")), 8000); }),
      ]);
      if (!isCurrent()) return;
      if (next) {
        setLegacy(next.hasLegacyDraft);
        if (next.hasDraft) setReview(next);
        else setNotice({ error: false, text: "No saved profile setup draft on this device." });
      } else {
        setNotice({ error: false, text: "Profile setup draft removed from this device. Your saved profile is unchanged." });
        onCleared?.();
      }
    } catch {
      if (isCurrent()) {
        generation.current++;
        setNotice({ error: true, text: "Could not confirm draft cleanup. Review the saved draft again." });
      }
    } finally {
      clearTimeout(timeout);
      pending.current = false;
      if (scopeCurrent()) setBusy(false);
    }
  }

  return (
    <View testID="profile-draft-cleanup" style={[styles.section, compact && styles.compact, { borderColor: colors.cardBorder }]}>
      {!compact ? <>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>Profile setup draft</Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>Remove unfinished profile setup saved for this account on this device. Your saved profile, photos, messages, and other accounts are unchanged.</Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>Drafts are kept on this device until setup is completed or you remove them. Older unlinked drafts are kept separately.</Text>
      </> : null}
      {legacy ? <Text testID="profile-draft-legacy" style={[styles.body, { color: colors.mutedForeground }]}>An older unlinked draft is also present. It is kept because its account and project cannot be verified.</Text> : null}
      {notice ? <Text testID="profile-draft-notice" accessibilityRole={notice.error ? "alert" : undefined} accessibilityLiveRegion="polite" style={[styles.body, { color: notice.error ? colors.destructive : colors.primary }]}>{notice.text}</Text> : null}
      {review ? (
        <View testID="profile-draft-review" style={styles.review}>
          {review.updatedAt ? <Text testID="profile-draft-saved-at" style={[styles.body, { color: colors.mutedForeground }]}>{t("Draft saved: {date}", { date: formatAppDate(review.updatedAt, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }, language) })}</Text> : null}
          <Text testID="profile-draft-confirmation-copy" style={[styles.body, { color: colors.foreground }]}>{review.damaged
            ? "This account's saved setup draft cannot be read. Delete the damaged copy from this device? Nothing will be restored or sent. This cannot be undone."
            : "Delete this saved setup draft? Unsubmitted text and choices will be removed from this device. This cannot be undone."}</Text>
          <View style={styles.actions}>
            <TouchableOpacity testID="profile-draft-cancel" accessibilityRole="button" accessibilityLabel="Keep draft" onPress={cancel} style={[styles.button, { borderColor: colors.cardBorder }]}>
              <X size={18} color={colors.foreground} /><Text style={[styles.buttonText, { color: colors.foreground }]}>Keep draft</Text>
            </TouchableOpacity>
            <TouchableOpacity testID="profile-draft-confirm" accessibilityRole="button" accessibilityLabel="Delete setup draft" onPress={() => void run(true)} style={[styles.button, { borderColor: colors.destructive }]}>
              <Trash2 size={18} color={colors.destructive} /><Text style={[styles.buttonText, { color: colors.destructive }]}>Delete setup draft</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity testID="profile-draft-open" accessibilityRole="button" accessibilityLabel="Review setup draft" accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void run(false)} style={[styles.button, { borderColor: colors.cardBorder, opacity: busy ? 0.6 : 1 }]}>
          <Eye size={18} color={colors.primary} /><Text style={[styles.buttonText, { color: colors.primary }]}>{busy ? "Working..." : "Review setup draft"}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 16, gap: 12 },
  compact: { borderTopWidth: 0, paddingTop: 0, paddingBottom: 8 },
  title: { fontSize: 15, lineHeight: 22, fontWeight: "700" },
  body: { fontSize: 14, lineHeight: 21 },
  review: { gap: 10 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  button: { minHeight: 48, borderWidth: 1, borderRadius: 999, paddingVertical: 12, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, flexShrink: 1 },
  buttonText: { fontSize: 14, lineHeight: 20, fontWeight: "600", flexShrink: 1 },
});
