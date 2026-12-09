import { decodeLanguagePack, languagePackCacheKey, LANGUAGE_PACK_LIMITS, validateLanguagePackBuild,
  validateLanguageRelease, type LanguagePackBuild, type TrustedLanguageRelease } from "./pack-contract.generated/languagePackContract";

export const LANGUAGE_CACHE_LIMITS = Object.freeze({ entries: 2, bytes: 2 * LANGUAGE_PACK_LIMITS.bytes,
  inventory: 4096, removals: 64, pending: 4 });
type Storage = { getAllKeys(): Promise<readonly string[]>; getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>; removeItem(key: string): Promise<void> };
type Exclusive = <T>(work: () => Promise<T>) => Promise<T>;
type Locks = { request: <T>(name: string, work: () => Promise<T>) => Promise<T> };
const prefix = "kurdlove.language-pack.v1.";
export function isLanguagePackCacheKey(key: string) {
  if (!key.startsWith(prefix)) return false;
  const match = /^([a-f0-9]{64})\.([a-f0-9]{64})\.([A-Za-z0-9-]{2,64})\.([a-f0-9]{64})$/.exec(key.slice(prefix.length));
  if (!match || match[0] !== key.slice(prefix.length)) return false;
  try { return Intl.getCanonicalLocales(match[3])[0] === match[3]; } catch { return false; }
}

// One coordinator per storage instance. No mutable disk index, clock or cached authority is trusted.
export function createLanguagePackCache(storage: Storage, exclusive: Exclusive = work => work()) {
  let tail: Promise<unknown> = Promise.resolve(), pending = 0, generation = 0, identity = "";
  function open(input: LanguagePackBuild, policy: TrustedLanguageRelease, signal?: AbortSignal) {
    const build = validateLanguagePackBuild(input), release = validateLanguageRelease(build, policy)!;
    if (!release || signal?.aborted) throw new Error("CACHE_CANCELLED");
    const signature = JSON.stringify([build.scope, build.sourceHash, build.locale, release]);
    if (signature !== identity) { identity = signature; generation++; }
    const own = generation, pins = [release.active, release.fallback].filter(pin => pin !== null);
    const allowed = new Map(pins.map(pin => [languagePackCacheKey(build, pin), pin]));
    const current = () => { if (own !== generation || signal?.aborted) throw new Error("CACHE_CANCELLED"); };
    async function inventory() {
      current(); const all = await storage.getAllKeys(); current();
      if (!Array.isArray(all) || all.length > LANGUAGE_CACHE_LIMITS.inventory ||
        all.some(key => typeof key !== "string") || new Set(all).size !== all.length) throw new Error("CACHE_INVENTORY_UNAVAILABLE");
      return all.filter(isLanguagePackCacheKey).sort();
    }
    async function prune() {
      const stale = (await inventory()).filter(key => !allowed.has(key));
      for (const key of stale.slice(0, LANGUAGE_CACHE_LIMITS.removals)) {
        current(); await storage.removeItem(key); current();
      }
      // Confirm deletions, including a native operation that returned without persisting its result.
      if ((await inventory()).some(key => !allowed.has(key))) throw new Error("CACHE_CLEANUP_INCOMPLETE");
      for (const [key, pin] of allowed) {
        current(); const saved = await storage.getItem(key); current();
        if (saved !== null) {
          try { decodeLanguagePack(saved, build, pin); }
          catch {
            await storage.removeItem(key); current();
            if (await storage.getItem(key) !== null) throw new Error("CACHE_CLEANUP_INCOMPLETE");
            current();
          }
        }
      }
    }
    function run<T>(work: () => Promise<T>): Promise<T> {
      try { current(); } catch (error) { return Promise.reject(error); }
      if (pending >= LANGUAGE_CACHE_LIMITS.pending) return Promise.reject(new Error("CACHE_BUSY"));
      pending++;
      const operation = tail.then(() => exclusive(async () => { current(); return work(); }));
      tail = operation.catch(() => undefined).finally(() => { pending--; });
      return operation;
    }
    return {
      prune: () => run(prune),
      getItem: (key: string) => run(async () => {
        const pin = allowed.get(key); if (!pin) throw new Error("CACHE_KEY_DENIED");
        await prune(); current(); const raw = await storage.getItem(key); current();
        if (raw !== null) {
          try { decodeLanguagePack(raw, build, pin); }
          catch { await storage.removeItem(key); current(); return null; }
        }
        return raw;
      }),
      setItem: (key: string, raw: string) => run(async () => {
        const pin = allowed.get(key); if (!pin) throw new Error("CACHE_KEY_DENIED");
        decodeLanguagePack(raw, build, pin);
        await prune();
        current(); await storage.setItem(key, raw); current();
      }),
    };
  }
  return { open };
}

export function createPlatformLanguagePackCache(storage: Storage, platform: string, locks?: Locks) {
  if (platform !== "web") return createLanguagePackCache(storage);
  // Browser tabs share AsyncStorage. Without a shared lock, use downloaded text in memory only.
  return createLanguagePackCache(storage, work => locks
    ? locks.request("kurdlove.language-pack.v1", work)
    : Promise.reject(new Error("CACHE_COORDINATION_UNAVAILABLE")));
}
