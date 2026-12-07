export class LanguageHttpError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

export async function readBoundedBytes(stream: ReadableStream<Uint8Array> | null, options: {
  maxBytes: number; length: string | null; signal: AbortSignal; timeoutMs?: number;
}): Promise<Uint8Array> {
  if (options.length !== null && (!/^(0|[1-9][0-9]*)$/.test(options.length) ||
    !Number.isSafeInteger(Number(options.length)) || Number(options.length) > options.maxBytes)) {
    throw new LanguageHttpError(413, "REQUEST_TOO_LARGE");
  }
  if (!stream) throw new LanguageHttpError(400, "INVALID_REQUEST");
  const reader = stream.getReader();
  let rejectStop: (error: Error) => void = () => {};
  const stopped = new Promise<never>((_, reject) => { rejectStop = reject; });
  const stop = (status: number, code: string) => {
    rejectStop(new LanguageHttpError(status, code));
    void reader.cancel().catch(() => {});
  };
  const cancel = () => stop(499, "REQUEST_CANCELLED");
  options.signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => stop(408, "REQUEST_TIMEOUT"), options.timeoutMs ?? 15000);
  // A fixed byte buffer also bounds memory for adversarial streams of one-byte chunks.
  const bytes = new Uint8Array(options.maxBytes);
  let total = 0;
  try {
    if (options.signal.aborted) throw new LanguageHttpError(499, "REQUEST_CANCELLED");
    while (true) {
      const { done, value } = await Promise.race([reader.read(), stopped]);
      if (done) break;
      if (value.byteLength > options.maxBytes - total) throw new LanguageHttpError(413, "REQUEST_TOO_LARGE");
      bytes.set(value, total);
      total += value.byteLength;
    }
    if (total === 0 || options.length !== null && total !== Number(options.length)) {
      throw new LanguageHttpError(400, "INVALID_REQUEST");
    }
    return bytes.subarray(0, total);
  } finally {
    clearTimeout(timer);
    options.signal.removeEventListener("abort", cancel);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function jsonText(bytes: Uint8Array): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new LanguageHttpError(400, "INVALID_REQUEST"); }
}

export function httpsOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.origin !== value || url.username || url.password) {
    throw new Error("Invalid language server origin");
  }
  return url.origin;
}
