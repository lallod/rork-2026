import { imageReferenceToBlob } from "@/lib/media/uploadMedia";
import { uploadMediaAsset } from "@/lib/media/storage";
import { createSignedSupabaseMediaUrl } from "@/lib/supabase/mediaUrls";

export type UploadedPostImage = {
  id: string;
  path: string;
  url: string;
};

function extensionFromMimeType(mimeType: string) {
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("webp")) return "webp";
  return "jpg";
}

export async function uploadSupabasePostImageAsset(userId: string, uri: string, sortOrder = 0): Promise<UploadedPostImage> {
  const blob = await imageReferenceToBlob(uri);
  const mimeType = blob.type || "image/jpeg";
  if (!mimeType.startsWith("image/")) {
    throw new Error("Selected file is not an image");
  }

  const path = `${userId}/${Date.now()}-${sortOrder}-${Math.random().toString(36).slice(2, 10)}.${extensionFromMimeType(mimeType)}`;
  const uploaded = await uploadMediaAsset({
    ownerId: userId,
    bucket: "post-media",
    path,
    blob,
    errorLabel: "Could not save post media metadata",
  });

  return { id: uploaded.id, path: uploaded.path, url: await createSignedSupabaseMediaUrl("post-media", uploaded.path) };
}

export async function uploadSupabasePostImage(userId: string, uri: string, sortOrder = 0) {
  return (await uploadSupabasePostImageAsset(userId, uri, sortOrder)).url;
}

export async function uploadSupabasePostImageAssets(userId: string, uris: string[]) {
  const uploaded: UploadedPostImage[] = [];
  for (const [index, uri] of uris.entries()) {
    uploaded.push(await uploadSupabasePostImageAsset(userId, uri, index));
  }
  return uploaded;
}

export async function uploadSupabasePostImages(userId: string, uris: string[]) {
  return (await uploadSupabasePostImageAssets(userId, uris)).map((image) => image.url);
}
