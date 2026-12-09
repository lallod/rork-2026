import { AppState, Platform } from "react-native";

export type MediaActivity = ReturnType<typeof createMediaActivity>;

// Native pickers and permission prompts may temporarily own the foreground.
// Only that explicit dialog phase may survive a background/foreground transition.
export function createMediaActivity(isOwnerCurrent: () => boolean, onInterrupt?: () => void) {
  let state = AppState.currentState;
  let focused = true;
  let valid = state === "active" && isOwnerCurrent();
  let disposed = false;
  let dialogOpen = false;
  let wake: (() => void) | null = null;
  const foreground = () => state === "active" && AppState.currentState === "active" && focused;
  const invalidate = () => {
    if (!valid) return;
    valid = false;
    onInterrupt?.();
  };
  const update = () => {
    if (!dialogOpen && !foreground()) invalidate();
    wake?.();
  };
  const change = AppState.addEventListener("change", next => { state = next; update(); });
  const blur = Platform.OS === "android"
    ? AppState.addEventListener("blur", () => { focused = false; update(); }) : null;
  const focus = Platform.OS === "android"
    ? AppState.addEventListener("focus", () => { focused = true; state = AppState.currentState; update(); }) : null;
  const owned = () => !disposed && valid && isOwnerCurrent();
  const isCurrent = () => owned() && !dialogOpen && foreground();
  const waitForReturn = () => {
    if (!owned() || foreground()) return Promise.resolve(owned() && foreground());
    return new Promise<boolean>(resolve => {
      const deadline = Date.now() + 5_000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const check = () => {
        if (timer) clearTimeout(timer);
        const withinDeadline = Date.now() < deadline;
        if (!owned() || foreground() || !withinDeadline) {
          wake = null;
          resolve(owned() && foreground() && withinDeadline);
        } else timer = setTimeout(check, 50);
      };
      wake = check;
      check();
    });
  };
  return {
    isCurrent,
    async dialog<T>(run: () => Promise<T>): Promise<T | null> {
      if (!isCurrent()) return null;
      dialogOpen = true;
      try {
        const result = await run();
        if (!await waitForReturn()) { invalidate(); return null; }
        return result;
      } finally {
        dialogOpen = false;
        update();
      }
    },
    dispose() {
      disposed = true;
      change.remove(); blur?.remove(); focus?.remove();
      wake?.();
    },
  };
}
