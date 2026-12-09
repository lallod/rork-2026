import { useEffect, useState } from "react";
import { AppState } from "react-native";
import type { Story } from "@/types/domain";
import { nextStoryExpiry } from "@/lib/stories/storyExpiry";

export function useStoryExpiryClock(stories: readonly Story[], enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  const nextExpiry = enabled ? nextStoryExpiry(stories, now) : Number.POSITIVE_INFINITY;

  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    const tick = () => { if (mounted) setNow(Date.now()); };
    const timer = Number.isFinite(nextExpiry)
      ? setTimeout(tick, Math.min(2_147_483_647, Math.max(1, nextExpiry - Date.now())))
      : null;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") tick();
    });
    return () => {
      mounted = false;
      if (timer !== null) clearTimeout(timer);
      subscription.remove();
    };
  }, [enabled, nextExpiry]);

  return now;
}
