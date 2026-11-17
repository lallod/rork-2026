import type { VerifiedLanguageActor } from "./repository.ts";
import { httpsOrigin, jsonText, LanguageHttpError, readBoundedBytes } from "./http.ts";

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function createLanguageSessionVerifier(config: { authOrigin: string; publicKey: string },
  fetcher: typeof fetch = fetch) {
  const origin = httpsOrigin(config.authOrigin), publicKey = config.publicKey;
  if (!publicKey || publicKey.length > 4096 || /[\s\r\n]/.test(publicKey)) throw new Error("Invalid Auth public key");
  return async (request: Request): Promise<VerifiedLanguageActor> => {
    const authorization = request.headers.get("Authorization") ?? "";
    if (authorization.length > 16384 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(authorization)) {
      throw new LanguageHttpError(401, "UNAUTHORIZED");
    }
    const controller = new AbortController();
    const cancel = () => controller.abort();
    request.signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, 8000);
    try {
      if (request.signal.aborted) throw new LanguageHttpError(499, "REQUEST_CANCELLED");
      // Online Auth verification is mandatory. Decoding claims below is not signature verification.
      const response = await fetcher(`${origin}/auth/v1/user`, { method: "GET", redirect: "error",
        credentials: "omit", cache: "no-store", signal: controller.signal,
        headers: { Authorization: authorization, apikey: publicKey, Accept: "application/json" } });
      if (response.status === 401 || response.status === 403) {
        void response.body?.cancel().catch(() => {});
        throw new LanguageHttpError(401, "UNAUTHORIZED");
      }
      if (response.status !== 200 || response.redirected || response.url && response.url !== `${origin}/auth/v1/user` ||
        !/^application\/json(?:\s*;.*)?$/i.test(response.headers.get("Content-Type") ?? "")) {
        void response.body?.cancel().catch(() => {});
        throw new LanguageHttpError(503, "RELEASE_UNAVAILABLE");
      }
      // fetch decompresses response bytes; a compressed wire length is not their decoded length.
      const encoding = response.headers.get("Content-Encoding");
      const user = JSON.parse(jsonText(await readBoundedBytes(response.body, { maxBytes: 65536,
        length: encoding && encoding !== "identity" ? null : response.headers.get("Content-Length"),
        signal: controller.signal, timeoutMs: 8000 })));
      const payload = authorization.slice(7).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const claims = JSON.parse(jsonText(Uint8Array.from(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "=")), c => c.charCodeAt(0))));
      const now = Date.now() / 1000;
      if (!user || typeof user.id !== "string" || user.id.length !== 36 || !uuid.test(user.id) || !claims || claims.sub !== user.id ||
        claims.iss !== `${origin}/auth/v1` || claims.role !== "authenticated" ||
        !(claims.aud === "authenticated" || Array.isArray(claims.aud) && claims.aud.includes("authenticated")) ||
        !Number.isSafeInteger(claims.exp) || claims.exp <= now ||
        claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now) ||
        claims.aal !== undefined && claims.aal !== "aal1" && claims.aal !== "aal2") {
        throw new LanguageHttpError(401, "UNAUTHORIZED");
      }
      if (controller.signal.aborted) throw new LanguageHttpError(503, "RELEASE_UNAVAILABLE");
      return { subject: user.id, role: "authenticated", expiresAt: claims.exp,
        ...(claims.aal ? { aal: claims.aal } : {}) };
    } catch (error) {
      if (request.signal.aborted) throw new LanguageHttpError(499, "REQUEST_CANCELLED");
      if (error instanceof LanguageHttpError && [401, 499].includes(error.status)) throw error;
      throw new LanguageHttpError(503, "RELEASE_UNAVAILABLE");
    } finally {
      clearTimeout(timer); request.signal.removeEventListener("abort", cancel);
    }
  };
}
