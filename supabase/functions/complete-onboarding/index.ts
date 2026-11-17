import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { getUserFromRequest } from "../_shared/supabase.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const user = await getUserFromRequest(request);
  if (!user) return jsonResponse({ message: "Unauthorized" }, { status: 401 });

  return jsonResponse({
    message: "Legacy onboarding completion is disabled. Save the profile through the launch-ready profile flow.",
  }, { status: 410 });
});
