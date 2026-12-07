// Candidate composition only: no Deno.serve and no deployed function entry point.
import { createAuthenticatedClient, requireActiveAdmin } from "../../functions/_shared/supabase.ts";
import { createLanguageDraftHandler } from "./gateway.ts";

export async function authorizeLanguageDraft(request: Request): Promise<
  { status: 401 | 403 } | { client: ReturnType<typeof createAuthenticatedClient> }
> {
  const access = await requireActiveAdmin(request, { superAdminOnly: true });
  if (access.error || !access.user) return { status: access.error?.status === 401 ? 401 : 403 };
  // Identity is verified above; keep subject, role and expiry binding for password sessions.
  try {
    const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const segment = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(segment.padEnd(Math.ceil(segment.length / 4) * 4, "=")));
    if (claims.sub !== access.user.id || claims.role !== "authenticated" ||
      typeof claims.exp !== "number" || claims.exp <= Date.now() / 1000) return { status: 403 };
  } catch { return { status: 403 }; }
  return { client: createAuthenticatedClient(request) };
}

export const handleLanguageDraft = createLanguageDraftHandler({
  async authorize(request) {
    const access = await authorizeLanguageDraft(request);
    if ("status" in access) return { status: access.status };
    return { execute: async command => access.client.rpc("admin_language_draft_command", { payload: command }) };
  },
});
