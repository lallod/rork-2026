import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import {
  createAuthenticatedClient,
  createServiceClient,
  getUserFromRequest,
} from "../_shared/supabase.ts";

const allowedKinds = new Set(["avatar", "card", "full"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ResolvedMediaRow = {
  profile_photo_id: string;
  owner_id: string;
  access_level: "full" | "blur";
  variant_kind: string;
  bucket: string | null;
  storage_path: string | null;
  external_url: string | null;
  mime_type: string | null;
  pixel_width: number | null;
  pixel_height: number | null;
  can_request_access: boolean;
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const user = await getUserFromRequest(request);
  if (!user) return jsonResponse({ message: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const requestedKind = typeof body.kind === "string" ? body.kind.trim().toLowerCase() : "card";
  const photoIds = Array.isArray(body.photoIds)
    ? [...new Set(body.photoIds.filter((value): value is string => typeof value === "string" && uuidPattern.test(value)))].slice(0, 50)
    : [];

  if (!allowedKinds.has(requestedKind) || photoIds.length === 0) {
    return jsonResponse({ message: "Valid photoIds and media kind are required" }, { status: 400 });
  }

  const userClient = createAuthenticatedClient(request);
  const { data, error } = await userClient.rpc("resolve_profile_photo_media", {
    photo_ids_value: photoIds,
    requested_kind_value: requestedKind,
  });
  if (error) return jsonResponse({ message: error.message }, { status: 403 });

  const serviceClient = createServiceClient();
  const media = await Promise.all(((data ?? []) as ResolvedMediaRow[]).map(async (row) => {
    let url = "";
    if (row.external_url && /^https:\/\//i.test(row.external_url)) {
      url = row.external_url;
    } else if (row.bucket && row.storage_path) {
      const ttlSeconds = 300;
      const { data: signed, error: signedError } = await serviceClient.storage
        .from(row.bucket)
        .createSignedUrl(row.storage_path, ttlSeconds);
      if (signedError) throw signedError;
      url = signed.signedUrl;
    }

    return {
      photoId: row.profile_photo_id,
      ownerId: row.owner_id,
      accessLevel: row.access_level,
      variantKind: row.variant_kind,
      url,
      width: row.pixel_width,
      height: row.pixel_height,
      canRequestAccess: row.can_request_access,
    };
  }));

  return jsonResponse(
    { media },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
