import { LANGUAGE_PACK_LIMITS, LanguagePackError } from "./pack-contract.generated/languagePackContract";

type PackResponse = { status: number; url: string; redirected: boolean; headers: { get(name: string): string | null };
  body: ReadableStream<Uint8Array> | null };
export type PackFetch = (url: string, init: { method: "GET"; credentials: "omit"; redirect: "error";
  headers: Record<string, string>; signal: AbortSignal }) => Promise<PackResponse>;

export async function downloadLanguagePack(fetcher: PackFetch, url: string, expectedBytes: number, signal: AbortSignal): Promise<string> {
  if (signal.aborted || !Number.isSafeInteger(expectedBytes) || expectedBytes < 1 || expectedBytes > LANGUAGE_PACK_LIMITS.bytes) throw new LanguagePackError("INVALID_PACK");
  const response = await fetcher(url, { method: "GET", credentials: "omit", redirect: "error", headers: { Accept: "application/json" }, signal });
  const reject = () => { void response.body?.cancel().catch(() => undefined); throw new LanguagePackError("INVALID_PACK"); };
  if (signal.aborted || response.status !== 200 || response.redirected || response.url !== url ||
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(response.headers.get("content-type") || "")) reject();
  const length = response.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) !== expectedBytes)) reject();
  if (!response.body?.getReader) reject();
  const reader = response.body!.getReader(), decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let bytes = 0, text = "", completed = false;
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    while (true) {
      if (signal.aborted) throw new LanguagePackError("INVALID_PACK");
      const chunk = await reader.read();
      if (signal.aborted) throw new LanguagePackError("INVALID_PACK");
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > expectedBytes || bytes > LANGUAGE_PACK_LIMITS.bytes) throw new LanguagePackError("PACK_TOO_LARGE");
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    if (bytes !== expectedBytes) throw new LanguagePackError("INVALID_PACK");
    completed = true; return text;
  } finally {
    signal.removeEventListener("abort", abort);
    if (!completed) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
