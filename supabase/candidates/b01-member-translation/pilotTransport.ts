import { buildTranslationPilotRequest, inspectTranslationPilotResponse } from "./pilotContract.ts";

// Inactive server-side pilot only; no route, environment access or member authorization.
export const TRANSLATION_PILOT_TRANSPORT_VERSION = "b01-transport-v1";
export const TRANSLATION_PILOT_MAX_RESPONSE_BYTES = 65536;
const model = "@cf/google/gemma-4-26b-a4b-it";

type Options = {
  accountId: string;
  apiToken: string;
  fetch: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
};
type Inspection = ReturnType<typeof inspectTranslationPilotResponse>;
type Result = (Inspection | { status: "rejected"; reason: string; retryAfterSeconds?: number }) & {
  requestAttempted: boolean;
  automaticRetry: false;
};
type JsonResult = { ok: true; value: unknown } | { ok: false; reason: string };

function retryAfter(value: string | null): number | undefined {
  if (!value || value.length > 128) return undefined;
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return Number.isSafeInteger(seconds) ? seconds : undefined;
  }
  // Accept an HTTP-date, not Date.parse's permissive bare-number/month shortcuts.
  if (!/^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) return undefined;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? Math.max(0, Math.ceil((milliseconds - Date.now()) / 1000)) : undefined;
}

function httpReason(status: number): string {
  if (status === 401) return "provider-unauthorized";
  if (status === 403) return "provider-forbidden";
  if (status === 408 || status === 504) return "provider-timeout";
  if (status === 429) return "rate-limited";
  if (status >= 500) return "provider-unavailable";
  return "provider-http-error";
}

function quotaReason(body: unknown): string {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return "rate-limited";
  const errors = (body as Record<string, unknown>).errors;
  if (!Array.isArray(errors)) return "rate-limited";
  const codes = errors.map((error: unknown) => error !== null && typeof error === "object"
    ? (error as Record<string, unknown>).code : undefined);
  // Only documented numeric codes, never provider text or a suggested paid upgrade.
  if (codes.includes(3036)) return "quota-exhausted";
  if (codes.includes(3040)) return "capacity-limited";
  return "rate-limited";
}

/** One invocation makes at most one attempt. A timeout does not undo provider usage. */
export async function runTranslationPilot(value: unknown, options: Options): Promise<Result> {
  let attempted = false;
  const reject = (reason: string, retryAfterSeconds?: number): Result => ({
    status: "rejected", reason, requestAttempted: attempted, automaticRetry: false,
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  });
  const timeoutMs = options?.timeoutMs ?? 15000;
  if (!options || typeof options.accountId !== "string" || !/^[a-f0-9]{32}$/.test(options.accountId)
    || typeof options.apiToken !== "string" || !/^[A-Za-z0-9._-]{1,4096}$/.test(options.apiToken)
    || typeof options.fetch !== "function" || !Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    return reject("invalid-configuration");
  }
  const callerSignal = options.signal;
  if (callerSignal?.aborted) return reject("cancelled");

  // Snapshot only declared fields before awaiting; later caller edits cannot change acceptance.
  const row = value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  const input = {
    source: row.source, target: row.target, text: row.text,
    preserve: Array.isArray(row.preserve) ? [...row.preserve] : row.preserve,
  };
  const request = buildTranslationPilotRequest(input);
  if (!request) return reject("invalid-input");

  const controller = new AbortController();
  let stopped: "cancelled" | "timeout" | undefined;
  let response: Response | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let finishStop: (result: Result) => void = () => {};
  const stopResult = new Promise<Result>((resolve) => { finishStop = resolve; });
  const cancelBody = () => {
    try {
      const pending = reader ? reader.cancel() : response?.body?.cancel();
      void pending?.catch(() => {});
    } catch { /* Cleanup must not expose a provider error or replace the bounded result. */ }
  };
  const stop = (reason: "cancelled" | "timeout") => {
    if (stopped) return;
    stopped = reason;
    controller.abort();
    cancelBody();
    finishStop(reject(reason));
  };
  const onAbort = () => stop("cancelled");
  callerSignal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => stop("timeout"), timeoutMs);

  async function readJson(): Promise<JsonResult> {
    if (!response?.body) return { ok: false, reason: "invalid-response-body" };
    const length = response.headers.get("content-length");
    if (length && /^\d+$/.test(length) && Number(length) > TRANSLATION_PILOT_MAX_RESPONSE_BYTES) {
      return { ok: false, reason: "response-too-large" };
    }
    const mime = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (mime !== "application/json") return { ok: false, reason: "invalid-response-type" };
    reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0;
    let text = "";
    try {
      while (!stopped) {
        const chunk = await reader.read();
        if (stopped) return { ok: false, reason: stopped };
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > TRANSLATION_PILOT_MAX_RESPONSE_BYTES) return { ok: false, reason: "response-too-large" };
        try { text += decoder.decode(chunk.value, { stream: true }); }
        catch { return { ok: false, reason: "invalid-response-encoding" }; }
      }
      try { return { ok: true, value: JSON.parse(text + decoder.decode()) }; }
      catch { return { ok: false, reason: "invalid-response-json" }; }
    } finally {
      try { void reader.cancel().catch(() => {}); } catch { /* Best-effort stream cleanup. */ }
      try { reader.releaseLock(); } catch { /* An abort can still have a pending read. */ }
      reader = undefined;
    }
  }

  async function perform(): Promise<Result> {
    try {
      if (stopped) return reject(stopped);
      attempted = true;
      response = await options.fetch(`https://api.cloudflare.com/client/v4/accounts/${options.accountId}/ai/run/${model}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${options.apiToken}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(request),
        signal: controller.signal,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
      });
      if (stopped) {
        cancelBody();
        return reject(stopped);
      }
      if (response.status !== 200) {
        const seconds = response.status === 429 || response.status === 503
          ? retryAfter(response.headers.get("retry-after")) : undefined;
        if (response.status === 429) {
          const body = await readJson();
          return reject(stopped ?? (body.ok ? quotaReason(body.value) : "rate-limited"), seconds);
        }
        return reject(httpReason(response.status), seconds);
      }
      const body = await readJson();
      if (stopped) return reject(stopped);
      if (!body.ok) return reject(body.reason);
      return { ...inspectTranslationPilotResponse(input, response.status, body.value), requestAttempted: attempted, automaticRetry: false };
    } catch {
      return reject(stopped ?? "network-error");
    }
  }

  try {
    if (callerSignal?.aborted) stop("cancelled");
    return await Promise.race([perform(), stopResult]);
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onAbort);
    controller.abort();
    cancelBody();
  }
}
