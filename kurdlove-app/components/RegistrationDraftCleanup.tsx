import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useIsFocused } from "expo-router";
import { Eye, Trash2, X } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { formatAppDate } from "@/lib/i18n";
import { useMessageForeground } from "@/lib/messages/useMessageForeground";
import { reviewRegistrationDraft, type RegistrationDraftReview } from "@/lib/onboarding/registrationDraft";

export default function RegistrationDraftCleanup({ onCleared }: { onCleared: () => void }) {
  const focused = useIsFocused();
  const foreground = useMessageForeground();
  const access = useAppAccess();
  if (!focused || !foreground.active || !access.hasLoadedStoredAccess || access.hasSessionRestoreError
    || access.hasLiveAuthSession || access.authUserId || access.verifiedAuthUserId) return null;
  return <CleanupSession key={foreground.revision} foreground={foreground} onCleared={onCleared} />;
}

function CleanupSession({ foreground, onCleared }: {
  foreground: ReturnType<typeof useMessageForeground>;
  onCleared: () => void;
}) {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const mounted = useRef(true);
  const pending = useRef(false);
  const generation = useRef(0);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<RegistrationDraftReview | null>(null);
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
  const scopeCurrent = () => mounted.current && foreground.isCurrent();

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
      const operation = remove && confirmed ? confirmed.clear().then(() => null) : reviewRegistrationDraft(isCurrent);
      const next = await Promise.race([
        operation,
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("Registration draft cleanup timed out")), 8000); }),
      ]);
      if (!isCurrent()) return;
      if (next) {
        setLegacy(next.hasLegacyDraft);
        if (next.hasDraft) setReview(next);
        else setNotice({ error: false, text: "No saved registration draft for this app on this device." });
      } else {
        setNotice({ error: false, text: "Saved registration draft removed. No account was changed." });
        onCleared();
      }
    } catch {
      if (isCurrent()) {
        generation.current++;
        setNotice({ error: true, text: "Could not confirm registration draft cleanup. Review the saved copy again." });
      }
    } finally {
      clearTimeout(timeout);
      pending.current = false;
      if (scopeCurrent()) setBusy(false);
    }
  }

  return (
    <View testID="registration-draft-cleanup" style={styles.section}>
      {legacy ? <Text testID="registration-draft-legacy" style={[styles.body, { color: colors.mutedForeground }]}>An older registration draft is kept separately on this device and has not been imported.</Text> : null}
      {notice ? <Text testID="registration-draft-notice" accessibilityRole={notice.error ? "alert" : undefined} accessibilityLiveRegion="polite" style={[styles.body, { color: notice.error ? colors.destructive : colors.primary }]}>{notice.text}</Text> : null}
      {review ? <View testID="registration-draft-review" style={styles.section}>
        {review.updatedAt ? <Text testID="registration-draft-saved-at" style={[styles.body, { color: colors.mutedForeground }]}>{t("Draft saved: {date}", { date: formatAppDate(review.updatedAt, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }, language) })}</Text> : null}
        <Text testID="registration-draft-confirmation-copy" style={[styles.body, { color: colors.foreground }]}>{review.damaged
          ? "This device's saved registration draft cannot be read. Delete the damaged copy? This cannot be undone."
          : "Delete the saved registration draft from this device? This cannot be undone."}</Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>Only the saved registration copy for this app on this device will be removed. Current form entries, accounts and email confirmation links are unchanged.</Text>
        <View style={styles.actions}>
          <TouchableOpacity testID="registration-draft-cancel" accessibilityRole="button" accessibilityLabel="Keep draft" onPress={cancel} style={[styles.button, { borderColor: colors.cardBorder }]}>
            <X size={18} color={colors.foreground} style={styles.icon} /><Text style={[styles.buttonText, { color: colors.foreground }]}>Keep draft</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="registration-draft-confirm" accessibilityRole="button" accessibilityLabel="Delete registration draft" onPress={() => void run(true)} style={[styles.button, { borderColor: colors.destructive }]}>
            <Trash2 size={18} color={colors.destructive} style={styles.icon} /><Text style={[styles.buttonText, { color: colors.destructive }]}>Delete registration draft</Text>
          </TouchableOpacity>
        </View>
      </View> : <TouchableOpacity testID="registration-draft-open" accessibilityRole="button" accessibilityLabel="Review registration draft" accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void run(false)} style={[styles.button, { borderColor: colors.cardBorder, opacity: busy ? 0.6 : 1 }]}>
        <Eye size={18} color={colors.primary} style={styles.icon} /><Text style={[styles.buttonText, { color: colors.primary }]}>{busy ? "Working..." : "Review registration draft"}</Text>
      </TouchableOpacity>}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  body: { fontSize: 14, lineHeight: 21 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  icon: { flexShrink: 0 },
  button: { minHeight: 48, borderWidth: 1, borderRadius: 999, paddingVertical: 12, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, flexShrink: 1 },
  buttonText: { fontSize: 14, lineHeight: 20, fontWeight: "600", flexShrink: 1 },
});
