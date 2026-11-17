import { jsonResponse, optionsResponse } from "./cors.ts";
import { requireActiveAdmin } from "./supabase.ts";

type Operation = "content" | "report" | "safety";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const version = /^[0-9a-f]{64}$/;
const failures: Record<string, { status: number; message: string }> = {
  C03_INVALID: { status: 400, message: "Invalid moderation request." },
  C03_NOT_FOUND: { status: 404, message: "This item is no longer available. Refresh and review it again." },
  C03_STATE_CONFLICT: { status: 409, message: "This item changed after review. Refresh and confirm the new state." },
  C03_REPLAY_CONFLICT: { status: 409, message: "This request ID belongs to a different action. Do not start another action until it is resolved." },
};

export function moderationHandler(operation: Operation) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return optionsResponse();
    if (request.method !== "POST") return jsonResponse({ code: "C03_METHOD", message: "Method not allowed" }, { status: 405 });
    const auth = await requireActiveAdmin(request);
    if (auth.error) return jsonResponse({ code: "C03_DENIED", message: auth.error.message }, { status: auth.error.status });
    const body = await request.json().catch(() => null);
    const invalid = () => jsonResponse({ code: "C03_INVALID", message: failures.C03_INVALID.message }, { status: 400 });
    if (!body || typeof body !== "object" || Array.isArray(body)) return invalid();
    const keys = body.phase === "prepare" ? ["phase", "command"] : ["phase", "command", "requestId", "expectedVersion"];
    if (!["prepare", "execute"].includes(body.phase) || Object.keys(body).length !== keys.length ||
      Object.keys(body).some(key => !keys.includes(key)) || !body.command || typeof body.command !== "object" ||
      Array.isArray(body.command) || new TextEncoder().encode(JSON.stringify(body.command)).length > 8192) return invalid();
    if (body.phase === "execute" && (typeof body.requestId !== "string" || !uuid.test(body.requestId) ||
      typeof body.expectedVersion !== "string" || !version.test(body.expectedVersion))) return invalid();
    // The actor and operation are never accepted from the request body.
    const args = { actor_id_value: auth.user.id, operation_value: operation, command_value: body.command };
    try {
      const { data, error } = body.phase === "prepare"
        ? await auth.supabase.rpc("admin_prepare_moderation", args)
        : await auth.supabase.rpc("admin_execute_moderation", {
          ...args, request_id_value: body.requestId, expected_version_value: body.expectedVersion,
        });
      if (!error) return jsonResponse({ data });
      const known = Object.hasOwn(failures, error.message) ? failures[error.message] : null;
      if (known) return jsonResponse({ code: error.message, message: known.message }, { status: known.status });
      if (error.code === "42501") return jsonResponse({ code: "C03_DENIED", message: "Active administrator access is required." }, { status: 403 });
      if (error.code === "22023" || error.code === "22P02") return invalid();
      if (error.code === "P0002") return jsonResponse({ code: "C03_NOT_FOUND", message: failures.C03_NOT_FOUND.message }, { status: 404 });
    } catch {
      // A transport failure cannot establish whether the transaction committed.
    }
    return jsonResponse({ code: "C03_UNCONFIRMED", message: "No confirmed result. Retry only the same request." }, { status: 503 });
  };
}
