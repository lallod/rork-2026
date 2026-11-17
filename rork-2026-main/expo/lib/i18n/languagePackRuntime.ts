import { LANGUAGE_PACK_LIMITS, validateLanguagePackBuild, validateLanguageRelease,
  type LanguagePackBuild, type TrustedLanguageRelease } from "./pack-contract.generated/languagePackContract";
import type { LoadedLanguagePack } from "./languagePackLoader";
import { LANGUAGE_AUTHORITY_LIMITS, type LanguageAuthorityLease } from "./pack-contract.generated/languageAuthorityContract";

export type LanguagePackBuildIdentity = { schemaVersion: number; appVersion: string; sourceHash: string; sources: string[];
  languages: { code: string; locale: string; direction: "ltr" | "rtl"; fallbackLocale: string; fontId: string }[] };
export type PinnedAppLanguageRelease = { environment: string; projectOrigin: string; publicOrigin: string;
  sourceHash: string; appVersion: string; releases: Record<string, TrustedLanguageRelease>; authority?: true };
type Loader = { load(): Promise<LoadedLanguagePack>; cancel(): void };
type Dependencies = { sha256(raw: string): Promise<string>;
  createLoader(build: LanguagePackBuild, release: TrustedLanguageRelease, signal?: AbortSignal): Promise<Loader>;
  reconcileCache?(build: LanguagePackBuild, release: TrustedLanguageRelease, signal: AbortSignal): Promise<void>;
  readAuthority?(build: LanguagePackBuild, signal: AbortSignal): Promise<LanguageAuthorityLease> };

export function bindLanguagePackVisibility(start: () => () => void, initiallyActive: boolean,
  subscribe: (listener: (active: boolean) => void) => () => void) {
  let cancel = () => {}, disposed = false, visible: boolean | null = null;
  const change = (active: boolean) => {
    if (disposed || visible === active) return;
    visible = active; cancel(); cancel = active ? start() : () => {};
  };
  change(initiallyActive);
  const unsubscribe = subscribe(change);
  return () => { disposed = true; unsubscribe(); cancel(); };
}

export function languagePackScopeText(identity: LanguagePackBuildIdentity, release: PinnedAppLanguageRelease, locale: string) {
  const language = identity.languages.find(item => item.locale === locale);
  if (!language) throw new Error("UNSUPPORTED_LANGUAGE");
  return JSON.stringify({ environment: release.environment, projectOrigin: release.projectOrigin,
    publicOrigin: release.publicOrigin, sourceHash: identity.sourceHash, appVersion: identity.appVersion,
    locale, direction: language.direction, fallbackLocale: language.fallbackLocale, fontId: language.fontId });
}

export function createAppLanguagePackRuntime(input: LanguagePackBuildIdentity, configured: PinnedAppLanguageRelease | null,
  environment: { name: string | undefined; projectOrigin: string | undefined }, dependencies: Dependencies) {
  // These are build-owned literals, never a release manifest read from cache, a URL or account data.
  const identity = JSON.parse(JSON.stringify(input)) as LanguagePackBuildIdentity;
  const release = configured && JSON.parse(JSON.stringify(configured)) as PinnedAppLanguageRelease | null;
  const runtimeEnvironment = { ...environment };
  let epoch = 0, revision = 0, stopPending: (() => void) | null = null;
  let active: { locale: string; messages: Readonly<Record<string, string>>; hash: string | null;
    deadline?: number; wallStart?: number; wallDeadline?: number } | null = null;
  const observed = new Map<string, { sequence: number; release: string }>();
  const listeners = new Set<() => void>();
  const notify = () => { revision += 1; for (const listener of listeners) listener(); };
  const clear = () => { if (active) { active = null; notify(); } };
  const eligible = () => {
    if (!release || identity.schemaVersion !== 1 || !["development", "staging", "production"].includes(release.environment) ||
      release.environment !== runtimeEnvironment.name || release.projectOrigin !== runtimeEnvironment.projectOrigin ||
      release.sourceHash !== identity.sourceHash || release.appVersion !== identity.appVersion ||
      !release.releases || typeof release.releases !== "object" || Array.isArray(release.releases)) return false;
    try {
      const project = new URL(release.projectOrigin);
      return project.protocol === "https:" && project.origin === release.projectOrigin;
    } catch { return false; }
  };
  function start(code: string) {
    stopPending?.(); const own = ++epoch; clear();
    let loader: Loader | null = null, stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null, expiryTimer: ReturnType<typeof setTimeout> | null = null;
    const authorityControl = new AbortController();
    const current = () => !stopped && own === epoch;
    const stop = () => {
      stopped = true; if (timer !== null) clearTimeout(timer); loader?.cancel();
      authorityControl.abort();
      if (refreshTimer !== null) clearTimeout(refreshTimer);
      if (expiryTimer !== null) clearTimeout(expiryTimer);
      if (own === epoch) clear();
    };
    stopPending = stop;
    const language = identity.languages.find(item => item.code === code);
    if (eligible() && language && release && (release.authority === true || Object.hasOwn(release.releases, language.locale))) {
      timer = setTimeout(stop, LANGUAGE_PACK_LIMITS.timeoutMs);
      void (async () => {
        const scope = await dependencies.sha256(languagePackScopeText(identity, release, language.locale));
        if (!current()) return;
        const build = validateLanguagePackBuild({ scope, sourceHash: identity.sourceHash, appVersion: identity.appVersion,
          locale: language.locale, direction: language.direction, fallbackLocale: language.fallbackLocale,
          fontId: language.fontId, publicOrigin: release.publicOrigin, sources: identity.sources });
        if (release.authority === true) {
          if (!dependencies.readAuthority) return;
          if (timer !== null) clearTimeout(timer); timer = null;
          const refresh = async () => {
            try {
              const lease = await dependencies.readAuthority!(build, authorityControl.signal);
              if (!current()) return;
              const policy = validateLanguageRelease(build, lease.release);
              const serialized = JSON.stringify(policy), previous = observed.get(scope);
              const wallStart = Date.now(), duration = Math.min(LANGUAGE_AUTHORITY_LIMITS.leaseMs, lease.expiresAt - wallStart);
              if (!policy || !Number.isSafeInteger(lease.sequence) || lease.sequence < 0 || lease.sequence >= Number.MAX_SAFE_INTEGER ||
                !Number.isSafeInteger(lease.expiresAt) || duration <= 0 || previous &&
                (lease.sequence < previous.sequence || lease.sequence === previous.sequence && serialized !== previous.release)) throw new Error("STALE_AUTHORITY");
              observed.set(scope, { sequence: lease.sequence, release: serialized });
              const validity = { deadline: performance.now() + duration, wallStart, wallDeadline: wallStart + duration };
              if (expiryTimer !== null) clearTimeout(expiryTimer);
              expiryTimer = setTimeout(() => { loader?.cancel(); if (current()) clear(); }, duration);
              if (!policy.active) {
                loader?.cancel(); clear();
                // Cleanup is best-effort and never delays bundled text or grants release authority.
                void dependencies.reconcileCache?.(build, policy, authorityControl.signal).catch(() => undefined);
                return;
              }
              if (active?.hash === policy.active.sha256) { active = { ...active, ...validity }; return; }
              loader?.cancel(); clear();
              loader = await dependencies.createLoader(build, policy, authorityControl.signal);
              if (!current()) { loader.cancel(); return; }
              const result = await loader.load();
              if (current() && result.kind === "package" && performance.now() < validity.deadline && Date.now() >= wallStart && Date.now() < validity.wallDeadline) {
                active = { locale: language.locale, messages: result.messages, hash: result.sha256, ...validity }; notify();
              }
            } catch { if (current()) { loader?.cancel(); clear(); } }
            finally { if (current()) refreshTimer = setTimeout(() => { void refresh(); }, LANGUAGE_AUTHORITY_LIMITS.refreshMs); }
          };
          await refresh(); return;
        }
        const policy = validateLanguageRelease(build, release.releases[language.locale]);
        if (!policy?.active) return;
        loader = await dependencies.createLoader(build, policy, authorityControl.signal);
        if (!current()) { loader.cancel(); return; }
        const result = await loader.load();
        if (current() && result.kind === "package") {
          active = { locale: language.locale, messages: result.messages, hash: result.sha256 }; notify();
        }
      })().catch(() => { if (current()) clear(); }).finally(() => { if (timer !== null) clearTimeout(timer); });
    }
    return () => { stop(); if (stopPending === stop) stopPending = null; };
  }
  return {
    start,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getRevision: () => revision,
    lookup(locale: string, source: string): string | undefined {
      if (active?.deadline !== undefined && (performance.now() >= active.deadline || Date.now() < active.wallStart! || Date.now() >= active.wallDeadline!)) return undefined;
      return active?.locale === locale && Object.hasOwn(active.messages, source) ? active.messages[source] : undefined;
    },
  };
}
