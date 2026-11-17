import { supabase } from "@/lib/supabase/client";
import { clearPendingMediaUpload, trackPendingMediaUpload } from "@/lib/media/mediaUploadRecovery";
import { runCompensatingMediaUpload } from "@/lib/media/mediaUploadTransaction";
import { clearMediaUploadActive, markMediaUploadActive } from "@/lib/media/mediaUploadRecoveryQueue";
import { resumeMediaAssetUpload, type MediaUploadResume } from "@/lib/media/resumableMediaAsset";
import { storageUploadBody } from "./storageUploadBody";

export type MediaBucket =
  | "profile-photos"
  | "post-media"
  | "story-media"
  | "service-media"
  | "event-media"
  | "message-media"
  | "reports-media"
  | "verification-media";

export type UploadedMediaObject = {
  path: string;
  url: string;
  byteSize: number;
  mimeType: string;
  provider: "supabase";
};

export type UploadedMediaAsset = UploadedMediaObject & {
  id: string;
};

export async function uploadMediaObject({
  bucket,
  path,
  blob,
  cacheControl = "3600",
  client = supabase,
  assertCurrent = () => undefined,
}: {
  bucket: MediaBucket;
  path: string;
  blob: Blob;
  cacheControl?: string;
  client?: typeof supabase;
  assertCurrent?: () => void;
}): Promise<UploadedMediaObject> {
  const mimeType = blob.type || "application/octet-stream";
  const body = await storageUploadBody(blob);
  assertCurrent();
  const { error } = await client.storage.from(bucket).upload(path, body, {
    cacheControl,
    contentType: mimeType,
    upsert: false,
  });
  if (error) throw error;
  return { path, url: "", byteSize: blob.size, mimeType, provider: "supabase" };
}

export async function uploadMediaObjectSet<T>({
  ownerId,
  bucket,
  objects,
  persist,
  client = supabase,
  canRollback = () => true,
  assertCurrent = () => undefined,
}: {
  ownerId: string;
  bucket: MediaBucket;
  objects: Array<{ path: string; blob: Blob; cacheControl?: string }>;
  persist: (uploaded: UploadedMediaObject[]) => Promise<T>;
  client?: typeof supabase;
  canRollback?: () => boolean;
  assertCurrent?: () => void;
}) {
  const uploaded: UploadedMediaObject[] = [];
  for (const object of objects) {
    markMediaUploadActive(bucket, object.path);
  }

  try {
    for (const object of objects) {
      await trackPendingMediaUpload(ownerId, bucket, object.path);
      uploaded.push(await uploadMediaObject({
        bucket,
        path: object.path,
        blob: object.blob,
        cacheControl: object.cacheControl,
        client,
        assertCurrent,
      }));
    }

    const result = await persist(uploaded);
    // A confirmed publication must not enter rollback because local tracking could not be cleared.
    await Promise.all(objects.map((object) => clearPendingMediaUpload(bucket, object.path).catch(() => undefined)));
    return result;
  } catch (error) {
    if (uploaded.length > 0 && canRollback()) {
      const { error: rollbackError } = await client.storage.from(bucket).remove(uploaded.map((item) => item.path));
      if (!rollbackError) {
        await Promise.all(uploaded.map((item) => clearPendingMediaUpload(bucket, item.path)));
      }
    }
    throw error;
  } finally {
    for (const object of objects) {
      clearMediaUploadActive(bucket, object.path);
    }
  }
}

export async function uploadMediaAsset({
  ownerId,
  bucket,
  path,
  blob,
  status = "approved",
  errorLabel,
  retainRecoveryTracking = false,
  resume,
  client = supabase,
  assertCurrent = () => undefined,
  canRollback = () => true,
}: {
  ownerId: string;
  bucket: MediaBucket;
  path: string;
  blob: Blob | (() => Promise<Blob>);
  status?: "pending" | "approved";
  errorLabel: string;
  retainRecoveryTracking?: boolean;
  resume?: MediaUploadResume;
  client?: typeof supabase;
  assertCurrent?: () => void;
  canRollback?: () => boolean;
}): Promise<UploadedMediaAsset> {
  if (resume) return resumeMediaAssetUpload({ ownerId, bucket, path, blob, status, resume });
  const preparedBlob = typeof blob === "function" ? await blob() : blob;
  assertCurrent();
  markMediaUploadActive(bucket, path);
  try {
    await trackPendingMediaUpload(ownerId, bucket, path);
    assertCurrent();
    const uploadedAsset = await runCompensatingMediaUpload({
      upload: () => uploadMediaObject({ bucket, path, blob: preparedBlob, client, assertCurrent }),
      persist: async (uploaded) => {
        assertCurrent();
        const { data: mediaAsset, error } = await client
          .from("media_assets")
          .insert({
            owner_id: ownerId,
            bucket,
            storage_path: uploaded.path,
            mime_type: uploaded.mimeType,
            byte_size: uploaded.byteSize,
            status,
          })
          .select("id")
          .single();
        assertCurrent();
        if (error) {
          const { data: committedAsset, error: reconcileError } = await client
            .from("media_assets")
            .select("id")
            .eq("owner_id", ownerId)
            .eq("bucket", bucket)
            .eq("storage_path", uploaded.path)
            .is("deleted_at", null)
            .maybeSingle();
          assertCurrent();
          if (!reconcileError && committedAsset?.id) {
            return { ...uploaded, id: committedAsset.id };
          }
          throw new Error(`${errorLabel}: ${error.message}`);
        }
        if (!mediaAsset?.id) throw new Error(`Invalid ${errorLabel.toLowerCase()} response`);
        return { ...uploaded, id: mediaAsset.id };
      },
      rollback: async (uploaded) => {
        if (!canRollback()) return;
        assertCurrent();
        const { error } = await client.storage.from(bucket).remove([uploaded.path]);
        if (error) throw error;
      },
    });
    if (!retainRecoveryTracking) {
      await clearPendingMediaUpload(bucket, path).catch(() => undefined);
    }
    return uploadedAsset;
  } finally {
    clearMediaUploadActive(bucket, path);
  }
}
