import { supabase } from "@/lib/supabase/client";
import type { PublicationAccount } from "@/lib/api/publicationAccount";

export type MediaPipelineFeatureKey =
  | "media_pipeline_v2"
  | "photo_blur_enabled"
  | "media_moderation_pending"
  | "media_cleanup_enabled";

const FLAG_CACHE_TTL_MS = 60_000;
const flagCache = new Map<MediaPipelineFeatureKey, { enabled: boolean; expiresAt: number }>();
const pendingFlags = new Map<MediaPipelineFeatureKey, Promise<boolean>>();

export async function isMediaPipelineFeatureEnabled(key: MediaPipelineFeatureKey, account?: PublicationAccount) {
  if (account) {
    // Account-bound reads must not reuse another session's cached or pending flag.
    account.assertCurrent();
    const { data, error } = await account.client.rpc("media_feature_enabled", { target_key: key });
    account.assertCurrent();
    if (error) throw new Error(`Could not read media pipeline feature ${key}: ${error.message}`);
    if (typeof data !== "boolean") throw new Error("Invalid media pipeline feature response");
    return data;
  }
  const cached = flagCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.enabled;

  const pending = pendingFlags.get(key);
  if (pending) return pending;

  const request = (async () => {
    const { data, error } = await supabase.rpc("media_feature_enabled", { target_key: key });
    if (error) {
      throw new Error(`Could not read media pipeline feature ${key}: ${error.message}`);
    }
    const enabled = data === true;
    flagCache.set(key, { enabled, expiresAt: Date.now() + FLAG_CACHE_TTL_MS });
    return enabled;
  })().finally(() => pendingFlags.delete(key));

  pendingFlags.set(key, request);
  return request;
}

export function clearMediaPipelineFlagCache() {
  flagCache.clear();
  pendingFlags.clear();
}
