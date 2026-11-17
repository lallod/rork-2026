import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { requireActiveAdmin } from "../_shared/supabase.ts";

const syntheticCreationDisabledMessage =
  "Synthetic user generation is disabled in production. Use real user acquisition and real onboarding data only.";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const auth = await requireActiveAdmin(request, {
    superAdminOnly: true,
    forbiddenMessage: "Only active real super admins can access synthetic generation controls.",
  });
  if (auth.error) return jsonResponse({ message: auth.error.message }, { status: auth.error.status });

  return jsonResponse({ message: syntheticCreationDisabledMessage }, { status: 410 });
});
