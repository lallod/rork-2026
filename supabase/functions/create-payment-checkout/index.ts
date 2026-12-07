import { jsonResponse, optionsResponse } from "../_shared/cors.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  return jsonResponse(
    { message: "KurdLove digital memberships must be purchased through Apple In-App Purchase or Google Play Billing in the native app." },
    { status: 410 },
  );
});
