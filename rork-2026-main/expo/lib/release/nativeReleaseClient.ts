import { evaluateNativeReleasePolicy, isNativeReleaseContext, type NativeReleaseContext, type NativeReleaseDecision } from './nativeReleasePolicy';
import { isNativePolicyUrl, NATIVE_POLICY_MAX_BYTES } from './nativeReleaseTransport';

export type NativeReleaseResult = Readonly<{
  decision: Exclude<NativeReleaseDecision, { status: 'unavailable' }>;
  issuedAtMs: number;
  expiresAtMs: number;
}>;
type BuildContext = Omit<NativeReleaseContext, 'nowMs' | 'lastAcceptedRevision'>;
type Dependencies = {
  storage: { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<unknown> };
  download(url: string, signal: AbortSignal): Promise<unknown>;
  now(): number;
  isCurrent(): boolean;
};

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    return `{${Object.keys(row).sort().map(key => `${JSON.stringify(key)}:${canonical(row[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function untilAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T | null> {
  return new Promise(resolve => {
    const abort = () => resolve(null);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    void work.then(resolve, () => resolve(null)).finally(() => signal.removeEventListener('abort', abort));
  });
}

export function createNativeReleaseClient(build: BuildContext, policyUrl: string, deps: Dependencies) {
  // A single device client serializes revision writes, including an aborted write still in flight.
  const captured: BuildContext = JSON.parse(JSON.stringify(build));
  const scope = captured.scope;
  const key = `kurdlove.native-release.v1:${JSON.stringify([policyUrl, scope.platform, scope.applicationId,
    scope.environment, scope.projectId, scope.backendOrigin])}`;
  let tail: Promise<unknown> = Promise.resolve();
  const current = (signal: AbortSignal) => !signal.aborted && deps.isCurrent();
  const context = (revision = 0, nowMs = deps.now()): NativeReleaseContext => ({ ...captured, nowMs, lastAcceptedRevision: revision });

  async function run(signal: AbortSignal): Promise<NativeReleaseResult | null> {
    if (!current(signal) || !isNativePolicyUrl(policyUrl) || !isNativeReleaseContext(context())) return null;
    const stored = await deps.storage.getItem(key);
    if (!current(signal)) return null;
    let revision = 0, prior: string | null = null;
    if (stored !== null) {
      if (stored.length > NATIVE_POLICY_MAX_BYTES) return null;
      const old: unknown = JSON.parse(stored);
      if (!old || typeof old !== 'object' || Array.isArray(old)) return null;
      const issuedAtMs = Date.parse(String((old as Record<string, unknown>).issuedAt));
      const checked = evaluateNativeReleasePolicy(old, context(0, issuedAtMs));
      if (checked.status === 'unavailable') return null;
      revision = checked.revision;
      prior = canonical(old);
    }
    const raw = await deps.download(policyUrl, signal);
    if (!current(signal)) return null;
    const decision = evaluateNativeReleasePolicy(raw, context(revision));
    if (decision.status === 'unavailable') return null;
    const encoded = canonical(raw);
    if (encoded.length > NATIVE_POLICY_MAX_BYTES || (decision.revision === revision && encoded !== prior)) return null;
    if (encoded !== prior) {
      if (!current(signal)) return null;
      await deps.storage.setItem(key, encoded);
    }
    if (!current(signal)) return null;
    const rechecked = evaluateNativeReleasePolicy(raw, context(decision.revision));
    if (rechecked.status === 'unavailable') return null;
    const dates = raw as { issuedAt: string; expiresAt: string };
    return { decision: rechecked, issuedAtMs: Date.parse(dates.issuedAt), expiresAtMs: Date.parse(dates.expiresAt) };
  }

  return {
    check(signal: AbortSignal): Promise<NativeReleaseResult | null> {
      const work = tail.then(() => run(signal)).catch(() => null);
      tail = work;
      return untilAbort(work, signal);
    },
  };
}
