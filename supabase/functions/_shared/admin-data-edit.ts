import { jsonResponse, optionsResponse } from "./cors.ts";
import { requireActiveAdmin } from "./supabase.ts";

type Operation = "master" | "profile" | "content";
type Command = { key: string; targetId: string | null; values: Record<string, unknown> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const failure = (code: string, status: number) => jsonResponse({ code, message: code }, { status });

// Only this transaction may write. A receipt lookup also fences off a delayed original
// request, so a confirmed "not_applied" can safely be followed by a new edit.
export function adminDataEditHandler(operation: Operation, normalize: (body: Record<string, unknown>) => Command) {
  return async (request: Request) => {
    if (request.method === "OPTIONS") return optionsResponse();
    if (request.method !== "POST") return failure("C03_EDIT_INVALID", 405);
    const auth = await requireActiveAdmin(request);
    if (auth.error) return failure("C03_EDIT_DENIED", auth.error.status);
    const body: unknown = await request.json().catch(() => null);
    if (!record(body) || typeof body.requestId !== "string" || !requestId.test(body.requestId)) return failure("C03_EDIT_INVALID", 400);
    let command: Command | null = null;
    try {
      if (body.phase === "receipt") {
        if (Object.keys(body).sort().join() !== "phase,requestId") throw new Error();
      } else if (body.phase === "execute") {
        const fields = operation === "master" ? "id,phase,requestId,table,values"
          : operation === "profile" ? "phase,requestId,section,userId,values" : "phase,requestId,targetId,targetType,values";
        if (Object.keys(body).sort().join() !== fields || !record(body.values)) throw new Error();
        command = normalize(body);
        if (!Object.keys(command.values).length || (command.targetId === null ? operation !== "master" : !uuid.test(command.targetId))) throw new Error();
        if (new TextEncoder().encode(JSON.stringify(command)).length > 65536) throw new Error();
      } else throw new Error();
    } catch { return failure("C03_EDIT_INVALID", 400); }
    try {
      const { data, error } = await auth.supabase.rpc("admin_execute_data_edit", {
        actor_id_value: auth.user.id, operation_value: operation,
        request_id_value: body.requestId, command_value: command,
      });
      if (error) {
        if (error.code === "42501") return failure("C03_EDIT_DENIED", 403);
        if (error.message === "C03_EDIT_REPLAY_CONFLICT") return failure(error.message, 409);
        if (error.message === "C03_EDIT_NOT_EDITABLE") return failure(error.message, 409);
        if (error.message === "C03_EDIT_NOT_FOUND") return failure(error.message, 404);
        if (error.message === "C03_EDIT_INVALID" || ["22023", "22P02", "22007", "22008", "22003", "23502", "23503", "23505", "23514"].includes(error.code)) return failure("C03_EDIT_INVALID", 400);
        return failure("C03_EDIT_UNCONFIRMED", 503);
      }
      if (!record(data) || data.format !== "kurdlove.data-edit-receipt.v1" || data.requestId !== body.requestId || data.operation !== operation ||
        !["applied", "not_applied"].includes(String(data.outcome))) return failure("C03_EDIT_UNCONFIRMED", 503);
      return jsonResponse({ data });
    } catch { return failure("C03_EDIT_UNCONFIRMED", 503); }
  };
}
