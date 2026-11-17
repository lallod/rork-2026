import { useSyncExternalStore } from "react";
import { soraniManualTranslations } from "../../rork-2026-main/expo/lib/i18n/soraniManual";
export * from "./member-translation-runtime-ports";
let language = new URLSearchParams(location.search).get("locale") === "ckb" ? "ckb" : "en";
const listeners = new Set<() => void>();
export function locale(value: string) { language = value; for (const listener of listeners) listener(); }
export function useLanguage() {
  const current = useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => language);
  return { language: current, isRTL: current === "ckb", fontsReady: true,
    t: (text: string) => current === "ckb" ? soraniManualTranslations[text] ?? text : text };
}
export const getApiBaseUrl = () => new URLSearchParams(location.search).get("api") ? "https://synthetic.invalid" : "";
export function useTheme() {
  const dark = new URLSearchParams(location.search).get("theme") === "dark";
  return { colors: dark
    ? { foreground: "#f0f5f2", mutedForeground: "#b4c3bc", primary: "#7ac89e", border: "#405448", destructive: "#ff9990" }
    : { foreground: "#18251f", mutedForeground: "#52665a", primary: "#205c42", border: "#b8cabe", destructive: "#a22c25" } };
}
