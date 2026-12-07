import { useEffect, useMemo, useRef, useState } from "react";
import { AppState, Platform } from "react-native";

export function useMessageForeground() {
  // Cached screens must not start queries with a not-yet-mounted generation.
  const [snapshot, setSnapshot] = useState(() => ({ active: false, revision: 0 }));
  const current = useRef(snapshot);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    let state = AppState.currentState;
    let androidFocused = true;
    const publish = (force = false) => {
      const active = state === "active" && androidFocused;
      if (!force && current.current.active === active) return;
      // Invalidate immediately, even when background/return events share one render.
      current.current = { active, revision: current.current.revision + 1 };
      setSnapshot(current.current);
    };
    const change = AppState.addEventListener("change", next => { state = next; publish(); });
    const blur = Platform.OS === "android"
      ? AppState.addEventListener("blur", () => { androidFocused = false; publish(); }) : null;
    const focus = Platform.OS === "android"
      ? AppState.addEventListener("focus", () => { androidFocused = true; state = AppState.currentState; publish(); }) : null;
    state = AppState.currentState;
    publish(true);
    return () => {
      mounted.current = false;
      current.current = { active: false, revision: current.current.revision + 1 };
      change?.remove();
      blur?.remove();
      focus?.remove();
    };
  }, []);

  return useMemo(() => ({
    active: snapshot.active,
    revision: snapshot.revision,
    isCurrent: () => mounted.current && snapshot.active && current.current === snapshot && AppState.currentState === "active",
  }), [snapshot]);
}
