import { decodeLanguageDraftQuery, projectLanguageDraftRead, LANGUAGE_DRAFT_READ_LIMITS,
  type LanguageDraftQuery } from "../../../packages/shared/src/languageDraftReadContract.ts";
import { LanguageDraftContractError } from "../../../packages/shared/src/languageDraftContract.ts";
import { boundedBody, InputError } from "./gateway.ts";

type Access = { status: 401 | 403 } | {
  execute: (query: LanguageDraftQuery) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
};
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const statuses: Record<string, number> = { INVALID_REQUEST: 400, INVALID_CURSOR: 400, UNAUTHORIZED: 401,
  FORBIDDEN: 403, DRAFT_NOT_FOUND: 404, REVISION_NOT_FOUND: 404, REQUEST_TOO_LARGE: 413, DRAFT_UNAVAILABLE: 503 };

export function createLanguageDraftReadHandler(dependencies: { authorize: (request: Request) => Promise<Access> }) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    try {
      const access = await dependencies.authorize(request);
      if ("status" in access) return json({ error: access.status === 401 ? "UNAUTHORIZED" : "FORBIDDEN" }, access.status);
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("Content-Type") || "")) {
        return json({ error: "UNSUPPORTED_MEDIA_TYPE" }, 415);
      }
      const query = decodeLanguageDraftQuery(await boundedBody(request, LANGUAGE_DRAFT_READ_LIMITS.requestBytes));
      if (request.signal.aborted) return json({ error: "REQUEST_CANCELLED" }, 499);
      const { data, error } = await access.execute(query);
      if (request.signal.aborted) return json({ error: "REQUEST_CANCELLED" }, 499);
      if (error) {
        const status = statuses[error.message || ""];
        return status && error.code === `PT${status}` ? json({ error: error.message }, status) : json({ error: "DRAFT_UNAVAILABLE" }, 503);
      }
      try {
        const body = JSON.stringify(projectLanguageDraftRead(data, query));
        if (new TextEncoder().encode(body).byteLength > LANGUAGE_DRAFT_READ_LIMITS.responseBytes) throw new Error("Response limit");
        return new Response(body, { status: 200, headers });
      } catch { return json({ error: "DRAFT_UNAVAILABLE" }, 503); }
    } catch (error) {
      if (error instanceof InputError) return json({ error: error.code }, error.status);
      if (error instanceof LanguageDraftContractError) return json({ error: error.code }, error.code === "REQUEST_TOO_LARGE" ? 413 : 400);
      return json({ error: "DRAFT_UNAVAILABLE" }, 503);
    }
  };
}
