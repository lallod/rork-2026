import type { PackFetch } from '../i18n/languagePackTransport';

export const NATIVE_POLICY_MAX_BYTES = 16384;

export function isNativePolicyUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
      && url.href === value && url.pathname !== '/';
  } catch { return false; }
}

// The exact source is pinned in the native build. Never attach a user's session to this public GET.
export async function downloadNativeReleasePolicy(fetcher: PackFetch, url: string, signal: AbortSignal): Promise<unknown> {
  if (!isNativePolicyUrl(url) || signal.aborted) throw new Error('Unavailable release policy');
  const response = await fetcher(url, { method: 'GET', credentials: 'omit', redirect: 'error',
    headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' }, signal });
  const reject = () => {
    void response.body?.cancel().catch(() => undefined);
    throw new Error('Unavailable release policy');
  };
  if (signal.aborted || response.status !== 200 || response.redirected || response.url !== url
      || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(response.headers.get('content-type') ?? '')) reject();
  const length = response.headers.get('content-length');
  const encoding = response.headers.get('content-encoding');
  if (length !== null && (!/^[1-9]\d*$/.test(length) || Number(length) > NATIVE_POLICY_MAX_BYTES)) reject();
  if (!response.body?.getReader) reject();
  const reader = response.body!.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let bytes = 0, text = '', complete = false;
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    while (true) {
      if (signal.aborted) throw new Error('Unavailable release policy');
      const chunk = await reader.read();
      if (signal.aborted) throw new Error('Unavailable release policy');
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > NATIVE_POLICY_MAX_BYTES) throw new Error('Unavailable release policy');
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    // Fetch exposes decoded bytes; an encoded response's wire length is not its decoded length.
    if (!bytes || (length !== null && (!encoding || encoding === 'identity') && bytes !== Number(length))) throw new Error('Unavailable release policy');
    const parsed: unknown = JSON.parse(text);
    complete = true;
    return parsed;
  } finally {
    signal.removeEventListener('abort', abort);
    if (!complete) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
