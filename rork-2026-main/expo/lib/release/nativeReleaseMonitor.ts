import type { NativeReleaseResult } from './nativeReleaseClient';

type Options = {
  check(signal: AbortSignal): Promise<NativeReleaseResult | null>;
  onChange(result: NativeReleaseResult | null): void;
  now(): number;
  isCurrent(): boolean;
  openUrl(url: string): Promise<unknown>;
};

export function createNativeReleaseMonitor(options: Options) {
  let active = false, stopped = false, generation = 0, opening = false, failedToOpen = false;
  let result: NativeReleaseResult | null = null;
  let controller: AbortController | null = null;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let retryAfter = 0;
  const clear = () => {
    generation += 1;
    controller?.abort(); controller = null;
    clearTimeout(deadline); clearTimeout(expiry);
    result = null;
    failedToOpen = false;
    if (!stopped) options.onChange(null);
  };
  const current = () => active && !stopped && options.isCurrent() && result !== null
    && result.issuedAtMs <= options.now() && result.expiresAtMs > options.now() ? result : null;

  function refresh() {
    if (!active || stopped || controller) return;
    if (!options.isCurrent()) { clear(); return; }
    if (options.now() < retryAfter) {
      clearTimeout(expiry);
      expiry = setTimeout(refresh, retryAfter - options.now());
      return;
    }
    clear();
    retryAfter = options.now() + 5000;
    const turn = generation;
    const request = new AbortController();
    controller = request;
    deadline = setTimeout(() => { if (turn === generation) clear(); }, 5000);
    void options.check(request.signal).then(value => {
      if (turn !== generation || !active || stopped || !options.isCurrent() || request.signal.aborted) return;
      clearTimeout(deadline); controller = null;
      result = value;
      result = current();
      options.onChange(result);
      if (result) {
        expiry = setTimeout(() => { clear(); refresh(); }, Math.max(1, result.expiresAtMs - options.now()));
      }
    }).catch(() => { if (turn === generation) clear(); });
  }

  return {
    refresh,
    setActive(value: boolean) {
      if (stopped || active === value) return;
      active = value;
      if (active) refresh(); else clear();
    },
    dismiss() { if (failedToOpen || current()?.decision.status === 'update-available') clear(); },
    async openUpdate(): Promise<boolean> {
      const value = current();
      if (opening || !value || !('updateUrl' in value.decision)) return false;
      const openGeneration = generation;
      opening = true;
      try { await options.openUrl(value.decision.updateUrl); return true; }
      catch { if (openGeneration === generation) failedToOpen = true; return false; }
      finally { opening = false; }
    },
    stop() { stopped = true; active = false; clear(); },
  };
}
