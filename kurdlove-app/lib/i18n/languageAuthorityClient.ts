import { decodeLanguageAuthority, languageAuthorityUrl, LANGUAGE_AUTHORITY_LIMITS,
  type LanguageAuthorityLease } from "./pack-contract.generated/languageAuthorityContract";
import type { LanguagePackBuild } from "./pack-contract.generated/languagePackContract";
import { downloadLanguagePack, type PackFetch } from "./languagePackTransport";

// Only a fresh HTTPS response from the build-pinned origin is authority. Never read this from storage.
export async function readLanguageAuthority(build: LanguagePackBuild, nonce: string, fetcher: PackFetch,
  signal: AbortSignal): Promise<LanguageAuthorityLease> {
  const url = languageAuthorityUrl(build, nonce), control = new AbortController();
  let rejectStop: (error: Error) => void = () => {};
  const stopped = new Promise<never>((_, reject) => { rejectStop = reject; });
  const cancel = () => { control.abort(); rejectStop(new Error("AUTHORITY_UNAVAILABLE")); };
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, LANGUAGE_AUTHORITY_LIMITS.timeoutMs);
  const work = async () => {
    if (signal.aborted || control.signal.aborted) throw new Error("AUTHORITY_UNAVAILABLE");
    const response = await fetcher(url, { method: "GET", credentials: "omit", redirect: "error",
      headers: { Accept: "application/json" }, signal: control.signal });
    const length = response.headers.get("content-length");
    if (control.signal.aborted || !length || !/^[1-9][0-9]*$/.test(length) ||
      Number(length) > LANGUAGE_AUTHORITY_LIMITS.bytes || response.headers.get("cache-control") !== "no-store, max-age=0") {
      void response.body?.cancel().catch(() => undefined); throw new Error("AUTHORITY_UNAVAILABLE");
    }
    const raw = await downloadLanguagePack(async () => response, url, Number(length), control.signal);
    if (control.signal.aborted) throw new Error("AUTHORITY_UNAVAILABLE");
    return decodeLanguageAuthority(raw, build, nonce, Date.now());
  };
  try { return await Promise.race([work(), stopped]); }
  finally { clearTimeout(timer); signal.removeEventListener("abort", cancel); control.abort(); }
}
