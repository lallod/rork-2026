import { runSupabaseMemberTranslation, type SupabaseTranslationOptions } from "./supabaseAccess.ts";

type ProviderOptions = Parameters<typeof runSupabaseMemberTranslation>[2];
export type TranslationGatewayOptions = Readonly<{
  enabled?: boolean;
  supabase: Omit<SupabaseTranslationOptions, "authorization" | "signal">;
  provider: Omit<ProviderOptions, "signal">;
  allowedOrigins: readonly string[];
}>;

/** Candidate only: no environment reads, listener, deployment or display approval. */
export function createMemberTranslationGateway(options: TranslationGatewayOptions) {
  const config = { ...options, supabase: { ...options.supabase }, provider: { ...options.provider },
    allowedOrigins: [...options.allowedOrigins] };
  const originValid = (value: string) => {
    try { const url = new URL(value); return url.origin === value && url.protocol === "https:" && !url.username && !url.password; }
    catch { return false; }
  };
  const valid = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(config.supabase.url)
    && config.allowedOrigins.length <= 10 && config.allowedOrigins.every(originValid);
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin");
    const cors = origin !== null && config.allowedOrigins.includes(origin);
    const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store, private",
      Pragma: "no-cache", Vary: "Origin", "X-Content-Type-Options": "nosniff" };
    if (cors) headers["Access-Control-Allow-Origin"] = origin!;
    const reply = (status: number, body = { status: "unavailable", memberDisplayApproved: false }) => new Response(JSON.stringify(body), { status, headers });
    if (!valid || !config.enabled) return reply(503);
    const url = new URL(request.url);
    if (url.origin !== config.supabase.url || url.pathname !== "/functions/v1/member-translation" || url.search || url.hash) return reply(404);
    if (origin !== null && !cors) return reply(403);
    if (request.method === "OPTIONS") {
      const requested = (request.headers.get("access-control-request-headers") ?? "").toLowerCase().split(",").map(value => value.trim()).filter(Boolean);
      if (!cors || request.headers.get("access-control-request-method") !== "POST"
        || requested.some(value => !["authorization", "apikey", "content-type"].includes(value))) return reply(403);
      return new Response(null, { status: 204, headers: { ...headers, "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Max-Age": "0" } });
    }
    if (request.method !== "POST") return reply(405);
    const authorization = request.headers.get("authorization") ?? "";
    if (!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/i.test(authorization) || authorization.length > 8200
      || request.headers.get("apikey") !== config.supabase.anonKey) return reply(401);
    if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? "")
      || request.headers.has("content-encoding") || Number(request.headers.get("content-length") ?? 0) > 1024) return reply(400);
    const controller = new AbortController();
    const abort = () => controller.abort();
    request.signal.addEventListener("abort", abort, { once: true });
    if (request.signal.aborted) abort();
    let stop: () => void = () => {};
    const stopped = new Promise<never>((_, reject) => { stop = () => reject(new Error("STOPPED")); controller.signal.addEventListener("abort", stop, { once: true }); });
    const timer = setTimeout(abort, 18000);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      return await Promise.race([stopped, (async () => {
        if (controller.signal.aborted || !request.body) return reply(400);
        reader = request.body.getReader(); const decoder = new TextDecoder("utf-8", { fatal: true });
        let text = "", size = 0;
        while (true) {
          const chunk = await reader.read(); if (controller.signal.aborted) return reply(503);
          if (chunk.done) break;
          size += chunk.value.byteLength; if (size > 1024) return reply(400);
          text += decoder.decode(chunk.value, { stream: true });
        }
        const input: unknown = JSON.parse(text + decoder.decode());
        const result = await runSupabaseMemberTranslation(input,
          { ...config.supabase, authorization, signal: controller.signal, totalTimeoutMs: 17000 },
          { ...config.provider, signal: controller.signal });
        if (controller.signal.aborted) return reply(503);
        // A successful pilot remains a review artifact. Never return its member text to the app.
        return reply(200, { status: result.status === "review-required" ? "review-required" : "unavailable", memberDisplayApproved: false });
      })()]);
    } catch { return reply(503); }
    finally {
      clearTimeout(timer); request.signal.removeEventListener("abort", abort); controller.signal.removeEventListener("abort", stop);
      controller.abort(); void reader?.cancel().catch(() => undefined);
    }
  };
}
