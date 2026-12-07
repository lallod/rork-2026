import { AccessibilityInfo, Platform } from "react-native";

export function initialReducedMotion() {
  if (Platform.OS === "web" && typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  // Avoid starting decorative motion before the native preference is known.
  return true;
}

export function subscribeReducedMotion(onChange: (reduced: boolean) => void) {
  let active = true;
  if (Platform.OS === "web" && typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => { if (active) onChange(media.matches); };
    media.addEventListener("change", update);
    update();
    return () => { active = false; media.removeEventListener("change", update); };
  }
  let revision = 0;
  const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", value => {
    revision += 1;
    if (active) onChange(value);
  });
  const initialRevision = revision;
  void AccessibilityInfo.isReduceMotionEnabled().then(value => {
    if (active && revision === initialRevision) onChange(value);
  }).catch(() => undefined);
  return () => { active = false; subscription.remove(); };
}
