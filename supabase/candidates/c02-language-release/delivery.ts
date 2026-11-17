import { decodeLanguagePack, validateLanguagePackBuild, validateLanguageRelease, type LanguagePackBuild,
  type LanguagePackPin, type TrustedLanguageRelease } from "../../../packages/shared/src/languagePackContract.ts";
import { LANGUAGE_AUTHORITY_FORMAT, LANGUAGE_AUTHORITY_LIMITS, validLanguageNonce } from "../../../packages/shared/src/languageAuthorityContract.ts";
import type { LanguageSqlPool } from "./repository.ts";

type PublicState = { sequence: number; release: TrustedLanguageRelease };
type PublicArtifact = { body: string; pin: LanguagePackPin };
export type LanguageDeliveryReader = { release(): Promise<unknown>; artifact(hash: string): Promise<unknown> };

export function createLanguageDeliveryReader(build: LanguagePackBuild, pool: LanguageSqlPool): LanguageDeliveryReader {
  const scope = validateLanguagePackBuild(build).scope;
  async function query(kind: "release" | "artifact", hash?: string) {
    const connection = await pool.acquire(); let failed = true;
    try {
      // One read-only statement obtains current visibility and the projection in the same snapshot.
      const result = await connection.query<{ value: unknown }>(kind === "release"
        ? "select language_delivery_private.read_release($1) value"
        : "select language_delivery_private.read_artifact($1,$2) value", kind === "release" ? [scope] : [scope, hash]);
      if (result.rows.length !== 1) throw new Error("DELIVERY_UNAVAILABLE");
      failed = false; return result.rows[0].value;
    } finally { await connection.release(failed); }
  }
  return { release: () => query("release"), artifact: hash => query("artifact", hash) };
}

export function createLanguageDeliveryGateway(input: LanguagePackBuild, enabled: boolean,
  ports: { reader: LanguageDeliveryReader; sha256(value: string): Promise<string>; now?: () => number }) {
  const build = validateLanguagePackBuild(input), now = ports.now ?? Date.now;
  let inFlight = 0;
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store, max-age=0",
    "CDN-Cache-Control": "no-store", "Surrogate-Control": "no-store", "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*" };
  const respond = (status: number, body: string) => new Response(body, { status,
    headers: { ...headers, "Content-Length": String(new TextEncoder().encode(body).byteLength) } });
  const error = (status: number) => respond(status, JSON.stringify({ error: status === 404 ? "NOT_AVAILABLE" : "DELIVERY_UNAVAILABLE" }));
  return async (request: Request) => {
    if (!enabled) return error(404);
    const url = new URL(request.url);
    if (url.origin !== build.publicOrigin || url.username || url.password || url.hash || request.method !== "GET" ||
      request.body !== null || request.signal.aborted) return error(404);
    const authority = url.pathname === `/language-releases/${build.scope}.json`;
    const nonce = url.searchParams.get("nonce");
    const artifact = /^\/language-packs\/([a-f0-9]{64})\.json$/.exec(url.pathname);
    if (authority ? !nonce || !validLanguageNonce(nonce) || url.search !== `?nonce=${nonce}` : !artifact || url.search !== "") return error(404);
    if (inFlight >= 8) return error(503);
    inFlight++;
    try {
      if (authority) {
        const state = await ports.reader.release() as PublicState | null;
        if (request.signal.aborted) return error(503);
        if (!state) return error(404);
        if (!Number.isSafeInteger(state.sequence) || state.sequence < 0 || state.sequence >= Number.MAX_SAFE_INTEGER) return error(503);
        const release = validateLanguageRelease(build, state.release);
        if (!release) return error(503);
        const issuedAt = now();
        if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) return error(503);
        return respond(200, JSON.stringify({ format: LANGUAGE_AUTHORITY_FORMAT, nonce, sequence: state.sequence,
          issuedAt, expiresAt: issuedAt + LANGUAGE_AUTHORITY_LIMITS.leaseMs, release }));
      }
      const stored = await ports.reader.artifact(artifact![1]) as PublicArtifact | null;
      if (!stored) return error(404);
      const pin = validateLanguageRelease(build, { scope: build.scope, active: stored.pin, fallback: null })?.active;
      if (!pin || pin.sha256 !== artifact![1]) return error(503);
      decodeLanguagePack(stored.body, build, pin);
      if (await ports.sha256(stored.body) !== pin.sha256) return error(503);
      if (request.signal.aborted) return error(503);
      return respond(200, stored.body);
    } catch { return error(503); }
    finally { inFlight--; }
  };
}
