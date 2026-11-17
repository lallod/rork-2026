import { validLanguageNonce, LANGUAGE_AUTHORITY_LIMITS } from "../../../packages/shared/src/languageAuthorityContract.ts";
import { httpsOrigin, readBoundedBytes } from "./http.ts";

type ProxyConfig = { enabled: boolean; publicOrigin: string; scope: string };
const upstream = "https://jajzwkfwuoxkvisvznet.supabase.co/functions/v1/c02-language-delivery";
const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store, max-age=0",
  "CDN-Cache-Control": "no-store", "Surrogate-Control": "no-store", "Pragma": "no-cache",
  "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff" };
const error = (status: number) => new Response(JSON.stringify({ error: status === 404 ? "NOT_AVAILABLE" : "DELIVERY_UNAVAILABLE" }), { status, headers });

// Public GET-only Worker: fixed staging upstream; never forwards cookies, keys or Authorization.
export function createLanguagePublicProxy(input: ProxyConfig | null, fetcher: typeof fetch = fetch) {
  const config = input ? { ...input } : null;
  if (config && (Object.keys(config).sort().join() !== "enabled,publicOrigin,scope" || typeof config.enabled !== "boolean" ||
    !/^[a-f0-9]{64}$/.test(config.scope) || httpsOrigin(config.publicOrigin) !== config.publicOrigin)) throw new Error("Invalid language proxy configuration");
  let inFlight = 0;
  return async (request: Request): Promise<Response> => {
    if (!config?.enabled) return error(404);
    const url = new URL(request.url), nonce = url.searchParams.get("nonce");
    const authority = url.pathname === `/language-releases/${config.scope}.json`;
    if (url.origin !== config.publicOrigin || url.username || url.password || url.hash || request.method !== "GET" ||
      request.body || request.signal.aborted || (authority ? !nonce || !validLanguageNonce(nonce) || url.search !== `?nonce=${nonce}`
        : !/^\/language-packs\/[a-f0-9]{64}\.json$/.test(url.pathname) || !!url.search)) return error(404);
    if (inFlight >= 8) return error(503);
    inFlight++;
    const controller = new AbortController();
    const abort = () => controller.abort();
    request.signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 20000);
    let response: Response | undefined;
    try {
      response = await fetcher(upstream + url.pathname + url.search, { method: "GET", redirect: "manual",
        cache: "no-store", signal: controller.signal, headers: { Accept: "application/json", "Accept-Encoding": "identity" } });
      if (response.status !== 200) return error(response.status === 404 ? 404 : 503);
      if (response.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json" ||
        response.headers.has("Content-Encoding") && response.headers.get("Content-Encoding") !== "identity") return error(503);
      const body = await readBoundedBytes(response.body, { maxBytes: authority ? LANGUAGE_AUTHORITY_LIMITS.bytes : 2 * 1024 * 1024,
        length: response.headers.get("Content-Length"), signal: controller.signal, timeoutMs: 15000 });
      if (controller.signal.aborted) return error(503);
      return new Response(new Uint8Array(body).buffer, { status: 200, headers: { ...headers, "Content-Length": String(body.byteLength) } });
    } catch { return error(503); }
    finally {
      clearTimeout(timer); request.signal.removeEventListener("abort", abort); controller.abort();
      if (response?.body && !response.body.locked) void response.body.cancel().catch(() => {});
      inFlight--;
    }
  };
}
