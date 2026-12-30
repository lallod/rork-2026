import React, { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { ArrowLeft, ArrowRight, HelpCircle, RotateCcw, Trash2 } from "lucide-react-native";
import { router } from "expo-router";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "./LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { clearLocalEventRecovery, InvalidLocalEventRecoveryError, LocalEventRecoveryAccessError, readLocalEventRecovery, type LocalEventRecovery } from "@/lib/events/localEventRecovery";
import { cleanupLocalEventCovers } from "@/lib/events/localEventCover";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";
import { goBackOrReplace } from "@/lib/routing/navigation";

export type EventRecoveryStore<T> = {
  kind?: "service" | "service-media";
  namespace: string;
  read: (ownerId: string) => Promise<T | null>;
  clear: (ownerId: string, record: T) => Promise<void>;
  title: (record: T) => string;
  needsHelp: (error: unknown) => boolean;
  prepare?: (ownerId: string, isCurrent: () => boolean) => Promise<void>;
};
const localRecoveryStore: EventRecoveryStore<LocalEventRecovery> = {
  namespace: "local-event-recovery", read: readLocalEventRecovery,
  clear: (ownerId, record) => clearLocalEventRecovery(ownerId, record.event), title: record => record.event.title,
  needsHelp: error => error instanceof InvalidLocalEventRecoveryError || error instanceof LocalEventRecoveryAccessError,
  prepare: (ownerId, isCurrent) => cleanupLocalEventCovers({ ownerId, isCurrent }).then(() => undefined),
};
export default function LocalEventRecoveryGate(props: { ownerId: string; children: (record: LocalEventRecovery | null) => React.ReactNode }) {
  return <EventRecoveryGate {...props} store={localRecoveryStore} />;
}
export function EventRecoveryGate<T>({ ownerId, children, store }: { ownerId: string; children: (record: T | null) => React.ReactNode; store: EventRecoveryStore<T> }) {
  const isService = store.kind === "service" || store.kind === "service-media";
  const isMediaEdit = store.kind === "service-media";
  const restoreError = isService ? "Could not restore service draft" : "Could not restore event draft";
  const { colors } = useTheme();
  const { t, isRTL } = useLanguage();
  const { topInset } = useMobileLayout();
  const account = useSettingsAccount(ownerId, store.namespace);
  const [phase, setPhase] = useState<"loading" | "error" | "help" | "choice" | "form">("loading");
  const [record, setRecord] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const choice = useRef(false);
  const load = useCallback(async () => {
    if (pending.current || !account.isCurrent()) return;
    pending.current = true; choice.current = false; setPhase("loading");
    try {
      void store.prepare?.(ownerId, account.isCurrent).catch(() => undefined);
      const saved = await store.read(ownerId);
      if (!account.isCurrent()) return;
      setRecord(saved); choice.current = Boolean(saved); setPhase(saved ? "choice" : "form");
    } catch (error) { if (account.isCurrent()) setPhase(store.needsHelp(error) ? "help" : "error"); }
    finally { pending.current = false; }
  }, [ownerId, account, store]);
  useEffect(() => { void load(); }, [load]);
  if (phase === "form") return <>{children(record)}</>;
  const failed = phase === "error" || phase === "help";
  const discard = () => {
    if (!record || !choice.current || pending.current || !account.isCurrent()) return;
    confirmAppAction(t(isService ? "Discard saved service draft?" : "Discard saved event draft?"), t(isService ? "Only the saved draft will be removed. A service already created will not be deleted." : "Only the saved draft will be removed. An event already created will not be deleted."), t("Discard draft"), () => {
      if (!choice.current || pending.current || !account.isCurrent()) return;
      pending.current = true; setBusy(true);
      void store.clear(ownerId, record).then(() => {
        if (!account.isCurrent()) return;
        choice.current = false; setRecord(null); setPhase("form");
      }).catch(() => { if (account.isCurrent()) showAppAlert(t(restoreError), t("Your saved draft was not changed. Try again.")); })
        .finally(() => { pending.current = false; if (account.isCurrent()) setBusy(false); });
    }, t("Cancel"));
  };
  return <View testID={isService ? "service-recovery-gate" : "event-recovery-gate"} style={[styles.page, { backgroundColor: colors.background, paddingTop: topInset + 16 }]}>
    <TouchableOpacity testID="event-recovery-back" accessibilityRole="button" accessibilityLabel="Back" disabled={busy} accessibilityState={{ disabled: busy }} onPress={() => { if ((!pending.current || phase === "loading") && account.isCurrent()) goBackOrReplace(isService ? "/my-services" : "/events"); }} style={styles.back}>
      {isRTL ? <ArrowRight size={22} color={colors.foreground} /> : <ArrowLeft size={22} color={colors.foreground} />}
    </TouchableOpacity>
    <ScrollView contentContainerStyle={styles.content}>
      {phase === "loading" ? <ActivityIndicator accessibilityLabel="Please wait..." color={colors.primary} /> : <>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{phase === "help" ? (isService ? "Saved service draft needs attention" : "Saved event draft needs attention") : phase === "error" ? restoreError : (isMediaEdit ? "Unfinished image changes" : isService ? "Unfinished service" : "Unfinished event")}</Text>
        {phase === "choice" && record ? <Text translate={false} style={[styles.eventTitle, { color: colors.foreground }]}>{store.title(record)}</Text> : null}
        <Text style={[styles.hint, { color: colors.textSecondary }]}>{phase === "help" ? (isService ? "This device's saved service draft could not be read safely. It has not been changed. Contact support or try again." : "This device's saved event draft could not be read safely. It has not been changed. Contact support or try again.") : phase === "error" ? "Your saved draft was not changed. Try again." : (isMediaEdit ? "Your image changes are saved on this device. Continue to check whether they were applied." : isService ? "A submitted draft is saved on this device. Continue to check whether the service was created." : "A submitted draft is saved on this device. Continue to check whether the event was created.")}</Text>
        <TouchableOpacity testID="event-recovery-resume" accessibilityRole="button" accessibilityLabel={failed ? "Try again" : "Continue saved draft"} disabled={busy} accessibilityState={{ disabled: busy }} style={[styles.button, { backgroundColor: colors.primary }]} onPress={() => {
          if (failed) { void load(); return; }
          if (!pending.current && choice.current && account.isCurrent()) { choice.current = false; setPhase("form"); }
        }}>
          <RotateCcw size={20} color={colors.primaryButtonText} /><Text style={[styles.buttonText, { color: colors.primaryButtonText }]}>{failed ? "Try again" : "Continue saved draft"}</Text>
        </TouchableOpacity>
        {phase === "help" ? <TouchableOpacity testID="event-recovery-help" accessibilityRole="button" accessibilityLabel="Contact support" style={[styles.button, { backgroundColor: colors.secondary }]} onPress={() => {
          if (pending.current || !account.isCurrent()) return;
          router.push({ pathname: "/settings-detail", params: { section: "help" } });
        }}>
          <HelpCircle size={20} color={colors.foreground} /><Text style={[styles.buttonText, { color: colors.foreground }]}>Contact support</Text>
        </TouchableOpacity> : null}
        {phase === "choice" ? <TouchableOpacity testID="event-recovery-discard" accessibilityRole="button" accessibilityLabel="Discard draft" disabled={busy} accessibilityState={{ disabled: busy }} style={[styles.button, { backgroundColor: colors.secondary }]} onPress={discard}>
          <Trash2 size={20} color={colors.foreground} /><Text style={[styles.buttonText, { color: colors.foreground }]}>{busy ? "Please wait..." : "Discard draft"}</Text>
        </TouchableOpacity> : null}
      </>}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 20 }, back: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  content: { width: "100%", maxWidth: 480, alignSelf: "center", gap: 16, paddingVertical: 24 },
  title: { fontSize: 22, lineHeight: 30, fontWeight: "700" }, eventTitle: { fontSize: 17, lineHeight: 25, fontWeight: "600" },
  hint: { fontSize: 14, lineHeight: 22 }, button: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, padding: 12, borderRadius: 999 },
  buttonText: { fontSize: 15, fontWeight: "700", flexShrink: 1, textAlign: "center" },
});
