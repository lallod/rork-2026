import { createAuthenticatedClient, createServiceClient, getUserFromRequest } from "../_shared/supabase.ts";
import { createPostMediaHandler } from "./handler.ts";

Deno.serve(createPostMediaHandler({
  authenticate: getUserFromRequest,
  async contract(request) {
    const { data, error } = await createAuthenticatedClient(request).rpc("post_audience_contract");
    if (error) throw error;
    return data;
  },
  async resolve(request, postId, assetId) {
    const { data, error } = await createAuthenticatedClient(request).rpc("resolve_post_media_reference", {
      post_id_value: postId, asset_id_value: assetId,
    });
    if (error) throw error;
    if (!Array.isArray(data) || data.length > 1) throw new Error("Invalid media reference");
    return data[0] ?? null;
  },
  async download(reference) {
    const { data, error } = await createServiceClient().storage.from(reference.bucket).download(reference.storage_path);
    if (error || !data) throw new Error("Media unavailable");
    return data;
  },
}));
