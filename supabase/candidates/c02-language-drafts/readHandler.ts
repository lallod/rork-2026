// Inactive composition only. Uses the same verified-user, super-admin and mandatory MFA gate.
import { authorizeLanguageDraft } from "./handler.ts";
import { createLanguageDraftReadHandler } from "./readGateway.ts";

export const handleLanguageDraftRead = createLanguageDraftReadHandler({
  async authorize(request) {
    const access = await authorizeLanguageDraft(request);
    if ("status" in access) return { status: access.status };
    return { execute: async query => access.client.rpc("admin_language_draft_read", { payload: query }) };
  },
});
