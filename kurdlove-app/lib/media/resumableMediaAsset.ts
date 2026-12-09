import type { SupabaseClient } from "@supabase/supabase-js";
import type { MediaBucket, UploadedMediaAsset, UploadedMediaObject } from "@/lib/media/storage";
import { storageUploadBody } from "./storageUploadBody";

export type MediaUploadResume = {
  assetId: string;
  client: SupabaseClient;
  assertCurrent: () => void;
  validateUploaded?: (uploaded: UploadedMediaObject) => void;
  inspectObject?: () => Promise<UploadedMediaObject | null>;
  cacheControl?: string;
};

export async function findResumableMediaObject(client: SupabaseClient, bucket: MediaBucket, path: string) {
  const separator = path.lastIndexOf("/");
  const folder = path.slice(0, separator);
  const name = path.slice(separator + 1);
  const { data, error } = await client.storage.from(bucket).list(folder, { search: name, limit: 2 });
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Could not check uploaded selfie");
  const object = data.find((item) => item.name === name && item.id);
  if (!object) return null;
  const byteSize = Number(object.metadata?.size);
  const mimeType = object.metadata?.mimetype;
  if (!Number.isFinite(byteSize) || byteSize <= 0 || typeof mimeType !== "string") {
    throw new Error("Could not check uploaded selfie");
  }
  return { path, url: "", byteSize, mimeType, provider: "supabase" } satisfies UploadedMediaObject;
}

// The caller retains stable IDs before invoking this helper. Uncertain
// writes are reconciled, never rolled back by deleting potentially committed media.
export async function resumeMediaAssetUpload({
  ownerId, bucket, path, blob, status, resume,
}: {
  ownerId: string;
  bucket: MediaBucket;
  path: string;
  blob: Blob | (() => Promise<Blob>);
  status: "pending" | "approved";
  resume: MediaUploadResume;
}): Promise<UploadedMediaAsset> {
  const { client, assetId, assertCurrent } = resume;
  async function committedAsset() {
    assertCurrent();
    const { data, error } = await client.from("media_assets")
      .select("id, mime_type, byte_size")
      .eq("id", assetId).eq("owner_id", ownerId).eq("bucket", bucket)
      .eq("storage_path", path).is("deleted_at", null).maybeSingle();
    assertCurrent();
    if (error) throw error;
    if (!data) return null;
    if (!data.mime_type || !Number.isFinite(data.byte_size) || data.byte_size <= 0) {
      throw new Error("Could not check uploaded selfie");
    }
    const result = { id: data.id, path, url: "", byteSize: data.byte_size, mimeType: data.mime_type, provider: "supabase" } satisfies UploadedMediaAsset;
    resume.validateUploaded?.(result);
    return result;
  }
  const committed = await committedAsset();
  if (committed) return committed;
  const inspectObject = resume.inspectObject ?? (() => findResumableMediaObject(client, bucket, path));
  let uploaded = await inspectObject();
  assertCurrent();
  if (!uploaded) {
    const prepared = typeof blob === "function" ? await blob() : blob;
    assertCurrent();
    resume.validateUploaded?.({ path, url: "", byteSize: prepared.size, mimeType: prepared.type, provider: "supabase" });
    const body = await storageUploadBody(prepared);
    assertCurrent();
    let uploadError: unknown;
    try {
      const result = await client.storage.from(bucket).upload(path, body, {
        upsert: false, contentType: prepared.type, cacheControl: resume.cacheControl ?? "3600",
      });
      uploadError = result.error;
    } catch (error) {
      uploadError = error;
    }
    assertCurrent();
    if (uploadError) {
      uploaded = await inspectObject();
      assertCurrent();
      if (!uploaded) throw uploadError;
    } else {
      uploaded = { path, url: "", byteSize: prepared.size, mimeType: prepared.type, provider: "supabase" };
    }
  }
  assertCurrent();
  resume.validateUploaded?.(uploaded);
  try {
    const { data, error } = await client.from("media_assets").insert({
      id: assetId, owner_id: ownerId, bucket, storage_path: path,
      mime_type: uploaded.mimeType, byte_size: uploaded.byteSize, status,
    }).select("id").single();
    assertCurrent();
    if (error) throw error;
    if (data?.id !== assetId) throw new Error("Could not save verification media metadata");
    return { ...uploaded, id: assetId };
  } catch (error) {
    const recovered = await committedAsset();
    if (recovered) return recovered;
    throw error;
  }
}
