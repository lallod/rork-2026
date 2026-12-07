// Fixed PostgREST transport. No SQL tunnel, service credential, retry, or request logging.
import type { LanguageReleaseApiCall, LanguageReleaseApiMethod } from "./apiAccess.ts";
import type { VerifiedLanguageActor } from "./repository.ts";
import { httpsOrigin, jsonText, LanguageHttpError, readBoundedBytes } from "./http.ts";

const limits: Record<LanguageReleaseApiMethod, { request: number; response: number }> = {
  admin_language_release_read: { request: 4096, response: 52 * 1024 * 1024 },
  admin_language_release_evidence: { request: 14 * 1024 * 1024, response: 4096 },
  admin_language_release_commit: { request: 16 * 1024 * 1024, response: 16384 },
};
const conflicts = new Set(["APPROVAL_REQUIRED", "STALE_SOURCE", "REVIEW_NOT_READY", "EVIDENCE_UNAVAILABLE",
  "SNAPSHOT_MISMATCH", "RELEASE_CONFLICT", "IDEMPOTENCY_CONFLICT", "INVALID_RELEASE", "NO_CHANGE"]);
function unavailable(): never { throw new LanguageHttpError(503, "RELEASE_UNAVAILABLE"); }

export function createLanguageReleaseRpc(config: { authOrigin: string; publicKey: string; authorization: string;
  signal: AbortSignal }, verifiedActor: VerifiedLanguageActor, fetcher: typeof fetch = fetch): LanguageReleaseApiCall {
  const origin = httpsOrigin(config.authOrigin), { publicKey, authorization, signal } = config, actor = { ...verifiedActor };
  if (!publicKey || publicKey.length > 4096 || /\s/.test(publicKey)) unavailable();
  if (!publicKey.startsWith("sb_publishable_")) {
    try {
      if (publicKey.split(".").length !== 3 || JSON.parse(Buffer.from(publicKey.split(".")[1], "base64url").toString()).role !== "anon") unavailable();
    } catch { unavailable(); }
  }
  if (authorization.length > 16384 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(authorization)) unavailable();
  // This is binding, NOT signature verification. The caller must first use the online Auth verifier.
  try {
    const claims = JSON.parse(Buffer.from(authorization.slice(7).split(".")[1], "base64url").toString());
    if (claims.sub !== actor.subject || claims.exp !== actor.expiresAt || claims.role !== "authenticated" ||
      actor.role !== "authenticated" || claims.iss !== `${origin}/auth/v1`) unavailable();
  } catch { unavailable(); }
  return async (method, parameters) => {
    if (!Object.hasOwn(limits, method) || !parameters || Object.keys(parameters).sort().join(",") !== "payload,proof" ||
      typeof parameters.payload !== "string" || !parameters.payload || Buffer.byteLength(parameters.payload) > limits[method].request ||
      typeof parameters.proof !== "string" || !/^[a-f0-9]{64}$/.test(parameters.proof) || parameters.proof.length !== 64) unavailable();
    if (signal.aborted) throw new LanguageHttpError(499, "REQUEST_CANCELLED");
    if (!Number.isSafeInteger(actor.expiresAt) || actor.expiresAt <= Date.now() / 1000) throw new LanguageHttpError(401, "UNAUTHORIZED");
    const controller = new AbortController(), cancel = () => controller.abort();
    signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, 15000), url = `${origin}/rest/v1/rpc/${method}`;
    try {
      const response = await fetcher(url, { method: "POST", redirect: "error", credentials: "omit", cache: "no-store",
        signal: controller.signal, headers: { Authorization: authorization, apikey: publicKey, Accept: "application/json",
          "Content-Type": "application/json", "Content-Profile": "public", "Accept-Profile": "public" },
        body: JSON.stringify(parameters) });
      if (response.redirected || response.url && response.url !== url ||
        !/^application\/json(?:\s*;.*)?$/i.test(response.headers.get("Content-Type") ?? "")) {
        void response.body?.cancel().catch(() => {}); unavailable();
      }
      const encoding = response.headers.get("Content-Encoding");
      let value;
      try {
        value = JSON.parse(jsonText(await readBoundedBytes(response.body, {
          maxBytes: response.status === 200 ? limits[method].response : 8192,
          length: encoding && encoding !== "identity" ? null : response.headers.get("Content-Length"),
          signal: controller.signal, timeoutMs: 15000,
        })));
      } catch { unavailable(); }
      if (controller.signal.aborted) unavailable();
      if (actor.expiresAt <= Date.now() / 1000) throw new LanguageHttpError(401, "UNAUTHORIZED");
      if (response.status !== 200) {
        if (response.status === 401) throw new LanguageHttpError(401, "UNAUTHORIZED");
        if (response.status === 403) throw new LanguageHttpError(403, "FORBIDDEN");
        if (response.status === 400 && value?.code === "PT400") throw new LanguageHttpError(400, "INVALID_REQUEST");
        if (response.status === 409 && value?.code === "PT409" && conflicts.has(value.message)) {
          throw new LanguageHttpError(409, value.message);
        }
        unavailable();
      }
      return value;
    } catch (error) {
      if (signal.aborted) throw new LanguageHttpError(499, "REQUEST_CANCELLED");
      if (error instanceof LanguageHttpError && [400, 401, 403, 409].includes(error.status)) throw error;
      unavailable();
    } finally { clearTimeout(timer); signal.removeEventListener("abort", cancel); }
  };
}
