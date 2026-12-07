import { createLocalTranslationSource } from "./localSource.ts";
import type { TranslationDocument } from "./supabaseAccess.ts";

export const SOURCE_STARTUP_BUDGET_MS = 1500;
export const SOURCE_RESOLVE_BUDGET_MS = 100;
type Source = Awaited<ReturnType<typeof createLocalTranslationSource>>;
type Resources = Parameters<typeof createLocalTranslationSource>[0];
type State = "idle" | "loading" | "ready" | "failed" | "disposed";

/** One detector per hosting isolate. No text cache, retries, network or HTTP endpoint. */
export function createTranslationSourceHost(loadResources: () => Promise<Resources>) {
  let state: State = "idle", source: Source | null = null, busy = false;
  let startup: Promise<boolean> | null = null;
  let finishStartup: ((success: boolean) => void) | null = null;
  const closeSource = () => {
    const current = source;
    source = null;
    try { current?.dispose(); } catch { /* Never expose detector internals or text. */ }
  };

  return Object.freeze({
    getState: () => state,
    initialize(): Promise<boolean> {
      if (state === "disposed" || state === "failed") return Promise.resolve(false);
      if (startup) return startup;
      state = "loading";
      const started = performance.now();
      startup = new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (success: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          finishStartup = null;
          if (!success && state === "loading") state = "failed";
          resolve(success);
        };
        const timer = setTimeout(() => finish(false), SOURCE_STARTUP_BUDGET_MS);
        finishStartup = finish;
        Promise.resolve().then(() => {
          if (state !== "loading") throw new Error("SOURCE_HOST_UNAVAILABLE");
          return loadResources();
        }).then((resources) => {
          if (state !== "loading" || performance.now() - started >= SOURCE_STARTUP_BUDGET_MS)
            throw new Error("SOURCE_HOST_UNAVAILABLE");
          return createLocalTranslationSource(resources);
        }).then((created) => {
          if (state !== "loading" || performance.now() - started >= SOURCE_STARTUP_BUDGET_MS) {
            created.dispose();
            finish(false);
            return;
          }
          source = created;
          state = "ready";
          finish(true);
        }).catch(() => finish(false));
      });
      return startup;
    },
    resolve(document: TranslationDocument, knownLiterals: readonly string[] = [], signal?: AbortSignal) {
      if (state !== "ready" || !source || busy || signal?.aborted) return null;
      const active = source, started = performance.now();
      busy = true;
      try {
        const result = active.resolve(document, knownLiterals);
        // A clock check withholds late results; it cannot preempt synchronous WASM.
        if (performance.now() - started >= SOURCE_RESOLVE_BUDGET_MS) {
          state = "failed";
          closeSource();
          return null;
        }
        return state === "ready" && source === active && !signal?.aborted ? result : null;
      } catch {
        state = "failed";
        closeSource();
        return null;
      } finally { busy = false; }
    },
    dispose() {
      state = "disposed";
      finishStartup?.(false);
      closeSource();
    },
  });
}
