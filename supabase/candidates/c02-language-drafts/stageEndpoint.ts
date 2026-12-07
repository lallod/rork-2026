// Inactive staging-only wrapper. The existing handlers retain their Auth/MFA checks.
type Handler = (request: Request) => Promise<Response>;
type Environment = (key: string) => string | undefined;
const stagingUrl = "https://jajzwkfwuoxkvisvznet.supabase.co";
const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function createStagingEndpoint(handler: Handler, environment: Environment = key => Deno.env.get(key)): Handler {
  return async request => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    let enabled = false;
    try {
      enabled = environment("SUPABASE_URL") === stagingUrl && environment("C02_LANGUAGE_DRAFT_STAGING_ENABLED") === "true";
    } catch { /* Missing environment permissions must not open the endpoint. */ }
    if (!enabled) return new Response(JSON.stringify({ error: "DRAFT_UNAVAILABLE" }), { status: 503, headers });
    return handler(request);
  };
}
