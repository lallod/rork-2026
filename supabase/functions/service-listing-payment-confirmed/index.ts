import { jsonResponse, optionsResponse } from "../_shared/cors.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  return jsonResponse({ message: "Service listing payment confirmation is not configured yet" }, { status: 501 });
});
