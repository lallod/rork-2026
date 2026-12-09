import { decodeLanguagePack, languagePackCacheKey, languagePackUrl, LANGUAGE_PACK_LIMITS, LanguagePackError,
  validateLanguagePackBuild, validateLanguageRelease, type LanguagePackBuild, type LanguagePackPin,
  type TrustedLanguageRelease } from "./pack-contract.generated/languagePackContract";

type Dependencies = { storage: { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
  sha256(raw: string): Promise<string>; download(url: string, bytes: number, signal: AbortSignal): Promise<string> };
export type LoadedLanguagePack = { kind: "bundled" | "package" | "cancelled"; origin: "bundled" | "cache" | "download" | "fallback-cache";
  version: number | null; sha256: string | null; persisted: boolean; messages: Readonly<Record<string, string>>; issues: string[] };
const empty = Object.freeze(Object.create(null)) as Readonly<Record<string, string>>;

export function createLanguagePackLoader(input: LanguagePackBuild, policy: TrustedLanguageRelease | null, dependencies: Dependencies) {
  const build = validateLanguagePackBuild(input), release = validateLanguageRelease(build, policy);
  let generation = 0;
  let pending: AbortController | null = null;
  const cancel = () => { generation += 1; pending?.abort(); pending = null; };
  async function load({ offline = false }: { offline?: boolean } = {}): Promise<LoadedLanguagePack> {
    cancel(); const own = generation, control = new AbortController(); pending = control;
    const issues: string[] = [];
    const bundled = (cancelled = false): LoadedLanguagePack => ({ kind: cancelled ? "cancelled" : "bundled", origin: "bundled",
      version: null, sha256: null, persisted: false, messages: empty, issues: [...issues] });
    if (!release?.active) { pending = null; return bundled(); }
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; control.abort(); }, LANGUAGE_PACK_LIMITS.timeoutMs);
    const assertCurrent = () => { if (generation !== own || control.signal.aborted) throw new Error("CANCELLED"); };
    async function bounded<T>(work: () => Promise<T>): Promise<T> {
      assertCurrent();
      return new Promise<T>((resolve, reject) => {
        const aborted = () => reject(new Error("CANCELLED"));
        control.signal.addEventListener("abort", aborted, { once: true });
        Promise.resolve().then(() => { assertCurrent(); return work(); }).then(value => {
          try { assertCurrent(); resolve(value); } catch (error) { reject(error); }
        }, reject).finally(() => control.signal.removeEventListener("abort", aborted));
      });
    }
    async function verify(raw: string, pin: LanguagePackPin) {
      const pack = decodeLanguagePack(raw, build, pin);
      if (await bounded(() => dependencies.sha256(raw)) !== pin.sha256) throw new LanguagePackError("HASH_MISMATCH");
      const messages = Object.create(null) as Record<string, string>;
      for (const item of pack.messages) messages[item.source] = item.value;
      return Object.freeze(messages);
    }
    async function cached(pin: LanguagePackPin, origin: "cache" | "fallback-cache"): Promise<LoadedLanguagePack | null> {
      try {
        const raw = await bounded(() => dependencies.storage.getItem(languagePackCacheKey(build, pin)));
        if (raw === null) return null;
        const messages = await verify(raw, pin);
        return { kind: "package", origin, version: pin.version, sha256: pin.sha256, persisted: true, messages, issues: [...issues] };
      } catch (error) { assertCurrent(); issues.push(error instanceof LanguagePackError ? error.code : "CACHE_UNAVAILABLE"); return null; }
    }
    try {
      const saved = await cached(release.active, "cache");
      if (saved) return saved;
      if (!offline) {
        try {
          const pin = release.active, raw = await bounded(() => dependencies.download(languagePackUrl(build, pin), pin.bytes, control.signal));
          const messages = await verify(raw, pin); let persisted = false;
          try {
            // Content-addressed, single-value writes never move an active pointer or replace a previous pack.
            const key = languagePackCacheKey(build, pin);
            await bounded(() => dependencies.storage.setItem(key, raw));
            persisted = await bounded(() => dependencies.storage.getItem(key)) === raw;
            if (!persisted) issues.push("CACHE_WRITE_UNCONFIRMED");
          } catch { assertCurrent(); issues.push("CACHE_WRITE_FAILED"); }
          return { kind: "package", origin: "download", version: pin.version, sha256: pin.sha256, persisted, messages, issues: [...issues] };
        } catch (error) { assertCurrent(); issues.push(error instanceof LanguagePackError ? error.code : "DOWNLOAD_UNAVAILABLE"); }
      }
      if (release.fallback) { const fallback = await cached(release.fallback, "fallback-cache"); if (fallback) return fallback; }
      return bundled();
    } catch {
      if (timedOut) issues.push("LOAD_TIMEOUT");
      return bundled(!timedOut);
    } finally { clearTimeout(timer); if (pending === control) pending = null; }
  }
  return { load, cancel };
}

export function resolveLanguagePackText(pack: LoadedLanguagePack, source: string, bundled: (source: string) => string): string {
  return pack.kind === "package" && Object.hasOwn(pack.messages, source) ? pack.messages[source] : bundled(source);
}
