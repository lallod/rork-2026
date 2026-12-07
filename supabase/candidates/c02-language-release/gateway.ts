import { validateLanguagePackBuild, validateLanguageRelease, type LanguagePackBuild, type TrustedLanguageRelease } from "../../../packages/shared/src/languagePackContract.ts";
import { LanguageReleaseError } from "./producer.ts";
import { decodeLanguageReleaseCommand, type LanguageReleaseState } from "./service.ts";
import type { VerifiedLanguageActor } from "./repository.ts";
import { httpsOrigin, jsonText, LanguageHttpError, readBoundedBytes } from "./http.ts";

export type LanguageEvidenceUpload = { requestId: string; draftId: string; reviewedRevision: number;
  snapshotHash: string; body: Uint8Array };
export type LanguageReleaseAccess = {
  execute(raw: string): Promise<unknown>;
  retainEvidence(input: LanguageEvidenceUpload): Promise<unknown>;
  readState(): Promise<LanguageReleaseState>;
};
type Dependencies = { verify(request: Request): Promise<VerifiedLanguageActor>;
  connect(actor: VerifiedLanguageActor): LanguageReleaseAccess;
  sha256(bytes: Uint8Array): Promise<string> };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hash = /^[a-f0-9]{64}$/;
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0 && (value as number) < Number.MAX_SAFE_INTEGER - 1;
const statuses: Record<string, number> = { INVALID_REQUEST: 400, APPROVAL_REQUIRED: 409, STALE_SOURCE: 409,
  REVIEW_NOT_READY: 422, EVIDENCE_UNAVAILABLE: 409, SNAPSHOT_MISMATCH: 409, RELEASE_CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409, INVALID_RELEASE: 503, NO_CHANGE: 409, RELEASE_UNAVAILABLE: 503 };
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new LanguageHttpError(400, "INVALID_REQUEST");
  return value as Record<string, unknown>;
}
function exact(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) {
    throw new LanguageHttpError(400, "INVALID_REQUEST");
  }
}
function parse(raw: string) {
  try { return object(JSON.parse(raw)); }
  catch { throw new LanguageHttpError(400, "INVALID_REQUEST"); }
}
function serverObject(value: unknown) {
  try { return object(value); }
  catch { throw new LanguageHttpError(503, "RELEASE_UNAVAILABLE"); }
}

export function projectLanguageReleaseState(build: LanguagePackBuild, value: unknown): LanguageReleaseState {
  try {
    const row = object(value), sequence = row.sequence;
    if (!Number.isSafeInteger(sequence) || (sequence as number) < 0 || (sequence as number) >= Number.MAX_SAFE_INTEGER - 1) throw new Error();
    const release = validateLanguageRelease(build, row.release as TrustedLanguageRelease);
    if (!release || [release.active, release.fallback].some(pin => pin && pin.version > (sequence as number))) throw new Error();
    return { sequence: sequence as number, release };
  } catch { throw new LanguageHttpError(503, "RELEASE_UNAVAILABLE"); }
}

export function createLanguageReleaseGateway(buildInput: LanguagePackBuild, options: {
  enabled: boolean; adminOrigin: string; basePath: string;
}, dependencies: Dependencies) {
  const build = validateLanguagePackBuild(JSON.parse(JSON.stringify(buildInput)));
  const origin = httpsOrigin(options.adminOrigin), enabled = options.enabled === true, path = options.basePath;
  if (!/^\/[a-z0-9/-]+$/.test(path) || path.endsWith("/") || path.includes("//")) throw new Error("Invalid language route path");
  let inFlight = 0;
  return async (request: Request): Promise<Response> => {
    const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
      "Vary": "Origin", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
    if (request.headers.get("Origin") === origin) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      headers.set("Access-Control-Allow-Headers", "authorization, content-type, x-language-evidence");
    }
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
    const url = new URL(request.url), route = url.pathname.slice(path.length);
    if (!url.pathname.startsWith(`${path}/`) || !["/command", "/evidence", "/state"].includes(route) || url.search) {
      return json({ error: "NOT_FOUND" }, 404);
    }
    if (request.headers.has("Origin") && request.headers.get("Origin") !== origin) return json({ error: "FORBIDDEN" }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") { headers.set("Allow", "POST, OPTIONS"); return json({ error: "METHOD_NOT_ALLOWED" }, 405); }
    if (!enabled) return json({ error: "RELEASE_DISABLED" }, 503);
    if (inFlight >= 8) return json({ error: "RATE_LIMITED" }, 429);
    inFlight++;
    try {
      const actor = await dependencies.verify(request);
      if (!actor || typeof actor.subject !== "string" || actor.subject.length !== 36 || !uuid.test(actor.subject) || actor.role !== "authenticated" ||
        !Number.isFinite(actor.expiresAt) || actor.expiresAt <= Date.now() / 1000) throw new LanguageHttpError(401, "UNAUTHORIZED");
      if (request.signal.aborted) throw new LanguageHttpError(499, "REQUEST_CANCELLED");
      if (request.headers.has("Content-Encoding") && request.headers.get("Content-Encoding") !== "identity") {
        throw new LanguageHttpError(415, "UNSUPPORTED_MEDIA_TYPE");
      }
      const isEvidence = route === "/evidence", type = request.headers.get("Content-Type") ?? "";
      if (!(isEvidence ? type === "application/octet-stream" : /^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(type))) {
        throw new LanguageHttpError(415, "UNSUPPORTED_MEDIA_TYPE");
      }
      let meta: Record<string, unknown> | undefined;
      if (isEvidence) {
        const raw = request.headers.get("X-Language-Evidence") ?? "";
        if (raw.length > 1024) throw new LanguageHttpError(413, "REQUEST_TOO_LARGE");
        meta = parse(raw);
        exact(meta, ["requestId", "scope", "draftId", "reviewedRevision", "snapshotHash", "sha256"]);
        if (meta.scope !== build.scope || typeof meta.requestId !== "string" || meta.requestId.length !== 36 || !uuid.test(meta.requestId) ||
          typeof meta.draftId !== "string" || meta.draftId.length !== 36 || !uuid.test(meta.draftId) || !positive(meta.reviewedRevision) ||
          typeof meta.snapshotHash !== "string" || meta.snapshotHash.length !== 64 || !hash.test(meta.snapshotHash) ||
          typeof meta.sha256 !== "string" || meta.sha256.length !== 64 || !hash.test(meta.sha256)) throw new LanguageHttpError(400, "INVALID_REQUEST");
      }
      const bytes = await readBoundedBytes(request.body, { maxBytes: isEvidence ? 10 * 1024 * 1024 : 8192,
        length: request.headers.get("Content-Length"), signal: request.signal });
      if (request.signal.aborted) throw new LanguageHttpError(499, "REQUEST_CANCELLED");
      if (actor.expiresAt <= Date.now() / 1000) throw new LanguageHttpError(401, "UNAUTHORIZED");
      const access = dependencies.connect({ ...actor });
      if (meta) {
        const digest = await dependencies.sha256(bytes);
        if (digest !== meta.sha256) throw new LanguageHttpError(409, "EVIDENCE_HASH_MISMATCH");
        if (request.signal.aborted) throw new LanguageHttpError(499, "REQUEST_CANCELLED");
        const result = serverObject(await access.retainEvidence({ requestId: meta.requestId as string, draftId: meta.draftId as string,
          reviewedRevision: meta.reviewedRevision as number, snapshotHash: meta.snapshotHash as string, body: bytes }));
        if (result.sha256 !== digest || result.bytes !== bytes.byteLength || typeof result.replayed !== "boolean") {
          throw new LanguageHttpError(503, "RELEASE_UNAVAILABLE");
        }
        return json({ ...meta, bytes: bytes.byteLength, replayed: result.replayed });
      }
      const raw = jsonText(bytes);
      if (route === "/state") {
        const query = parse(raw); exact(query, ["format", "scope"]);
        if (query.format !== "kurdlove.language-release-state.v1" || query.scope !== build.scope) throw new LanguageHttpError(400, "INVALID_REQUEST");
        return json({ scope: build.scope, head: projectLanguageReleaseState(build, await access.readState()) });
      }
      const command = decodeLanguageReleaseCommand(raw);
      if (command.scope !== build.scope) throw new LanguageHttpError(400, "INVALID_REQUEST");
      const receipt = serverObject(await access.execute(raw));
      const result = projectLanguageReleaseState(build, receipt.result), head = projectLanguageReleaseState(build, receipt.head);
      if (typeof receipt.replayed !== "boolean" || result.sequence !== command.expectedSequence + 1 || head.sequence < result.sequence ||
        (!receipt.replayed || head.sequence === result.sequence) && JSON.stringify(result) !== JSON.stringify(head) ||
        command.operation === "bundled" && (result.release.active || result.release.fallback) ||
        command.operation === "activate" && result.release.active?.version !== result.sequence ||
        command.operation === "rollback" && (result.release.active?.sha256 !== command.targetSha256 || result.release.fallback)) {
        throw new LanguageHttpError(503, "RELEASE_UNAVAILABLE");
      }
      return json({ requestId: command.requestId, scope: build.scope, replayed: receipt.replayed, result, head });
    } catch (error) {
      if (error instanceof LanguageHttpError) return json({ error: error.code }, error.status);
      if (error instanceof LanguageReleaseError) {
        const code = Object.hasOwn(statuses, error.message) ? error.message : "RELEASE_UNAVAILABLE";
        return json({ error: code }, statuses[code]);
      }
      return json({ error: "RELEASE_UNAVAILABLE" }, 503);
    } finally { inFlight--; }
  };
}
