import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { useNavigation, usePreventRemove } from "expo-router/react-navigation";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";
import { useLanguage } from "@/contexts/LanguageContext";

export function useUnsavedChanges(dirty: boolean, busy: boolean, isCurrent: () => boolean, options?: { kind: "draft"; isBusy?: () => boolean; scope?: string | null }) {
  const navigation = useNavigation();
  const { t } = useLanguage();
  const bypass = useRef(false);
  const leaveRevision = useRef(0);
  const latest = useRef({ dirty, busy, isCurrent, options });
  latest.current = { dirty, busy, isCurrent, options };
  useEffect(() => { bypass.current = false; leaveRevision.current++; }, [options?.scope]);
  const isBusy = () => latest.current.busy || Boolean(latest.current.options?.isBusy?.());

  const requestLeave = (leave: () => void) => {
    const revision = ++leaveRevision.current;
    if (!latest.current.isCurrent()) { leave(); return; }
    if (isBusy()) {
      showAppAlert(t("Please wait"), t(options?.kind === "draft" ? "Please wait until the current action finishes." : "Your profile update is still in progress. Try again when it finishes."));
      return;
    }
    if (bypass.current || !latest.current.dirty) { leave(); return; }
    const accountIsCurrent = latest.current.isCurrent;
    confirmAppAction(t(options?.kind === "draft" ? "Discard draft?" : "Discard profile changes?"), t(options?.kind === "draft" ? "Your unsaved changes will be lost." : "Your unsaved profile changes will be lost."), t("Discard"), () => {
      if (!accountIsCurrent() || isBusy() || revision !== leaveRevision.current) return;
      bypass.current = true;
      leave();
    }, t("Cancel"));
  };
  usePreventRemove(dirty || busy, ({ data }) => {
    if (bypass.current || !isCurrent()) { navigation.dispatch(data.action); return; }
    requestLeave(() => navigation.dispatch(data.action));
  });

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const state = latest.current;
      if (bypass.current || !state.isCurrent() || (!state.dirty && !state.busy && !state.options?.isBusy?.())) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, []);

  return { requestLeave, allowSavedExit: () => { bypass.current = true; } };
}
