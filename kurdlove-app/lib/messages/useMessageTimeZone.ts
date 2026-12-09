import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";

function deviceTimeZone(): string | undefined {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export function useMessageTimeZone(enabled: boolean) {
  const [timeZone, setTimeZone] = useState(deviceTimeZone);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let androidFocused = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    const refresh = () => {
      if (!disposed && androidFocused && AppState.currentState === "active") setTimeZone(deviceTimeZone());
    };
    const sync = () => {
      clearInterval(timer);
      timer = undefined;
      if (disposed || !androidFocused || AppState.currentState !== "active") return;
      refresh();
      // A foreground device can change zone without a navigation or data update.
      timer = setInterval(refresh, 60_000);
    };
    const change = AppState.addEventListener("change", sync);
    const blur = Platform.OS === "android"
      ? AppState.addEventListener("blur", () => { androidFocused = false; sync(); }) : null;
    const focus = Platform.OS === "android"
      ? AppState.addEventListener("focus", () => { androidFocused = true; sync(); }) : null;
    if (Platform.OS === "web" && typeof window !== "undefined") window.addEventListener("focus", sync);
    sync();
    return () => {
      disposed = true;
      clearInterval(timer);
      change.remove();
      blur?.remove();
      focus?.remove();
      if (Platform.OS === "web" && typeof window !== "undefined") window.removeEventListener("focus", sync);
    };
  }, [enabled]);

  return timeZone;
}
