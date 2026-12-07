type MediaReference = { bucket: string; storage_path: string; mime_type: string; byte_size: number };
type Dependencies = {
  authenticate: (request: Request) => Promise<{ id: string } | null>;
  contract: (request: Request) => Promise<number>;
  resolve: (request: Request, postId: string, assetId: string) => Promise<MediaReference | null>;
  download: (reference: MediaReference) => Promise<Blob>;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "private, no-store, max-age=0",
  "Vary": "Authorization",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
const json = (message: string, status: number) => new Response(JSON.stringify({ message }), {
  status, headers: { ...headers, "Content-Type": "application/json" },
});

function validReference(value: MediaReference | null, postId: string, assetId: string): value is MediaReference {
  if (!value || value.bucket !== "post-media" || value.mime_type !== "image/jpeg"
    || !Number.isSafeInteger(value.byte_size) || value.byte_size < 1 || value.byte_size > 5 * 1024 * 1024) return false;
  const [owner, area, post, file, extra] = value.storage_path.split("/");
  return uuid.test(owner ?? "") && area === "restricted-posts" && post === postId
    && file === `${assetId}.jpg` && extra === undefined;
}

export function createPostMediaHandler(deps: Dependencies) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (!["GET", "POST"].includes(request.method)) return json("Method not allowed", 405);
    try {
      const user = await deps.authenticate(request);
      if (!user || !uuid.test(user.id)) return json("Unauthorized", 401);
      if (request.method === "POST") {
        const body = await request.json().catch(() => null);
        if (!body || Object.keys(body).length !== 1 || body.operation !== "capabilities") return json("Invalid request", 400);
        if (await deps.contract(request) !== 1) return json("Post visibility is unavailable", 503);
        return new Response(JSON.stringify({ contract: 1, userId: user.id, delivery: "authenticated-bytes" }), {
          headers: { ...headers, "Content-Type": "application/json" },
        });
      }
      const url = new URL(request.url);
      const postId = url.searchParams.get("postId") ?? "";
      const assetId = url.searchParams.get("assetId") ?? "";
      if (!uuid.test(postId) || !uuid.test(assetId) || [...url.searchParams.keys()].length !== 2) return json("Invalid request", 400);
      const reference = await deps.resolve(request, postId, assetId);
      if (!validReference(reference, postId, assetId)) return json("Media unavailable", 404);
      const blob = await deps.download(reference);
      if (blob.type !== "image/jpeg" || blob.size !== reference.byte_size || blob.size > 5 * 1024 * 1024) return json("Media unavailable", 404);
      // A block/unfollow/deletion during storage IO must not deliver bytes.
      const current = await deps.resolve(request, postId, assetId);
      if (!validReference(current, postId, assetId) || current.storage_path !== reference.storage_path
        || current.byte_size !== reference.byte_size || request.signal.aborted) return json("Media unavailable", 404);
      return new Response(blob, { headers: { ...headers, "Content-Type": "image/jpeg", "Content-Length": String(blob.size) } });
    } catch {
      // Storage paths, database details and provider credentials never reach callers.
      return json("Media unavailable", 503);
    }
  };
}
