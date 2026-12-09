import { imageReferenceToBlob } from "@/lib/media/uploadMedia";
import { uploadMediaAsset } from "@/lib/media/storage";
import { createSignedSupabaseMediaUrl } from "@/lib/supabase/mediaUrls";

export type UploadedServiceImage = {
  id: string;
  path: string;
  url: string;
};

function extensionFromMimeType(mimeType: string) {
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("webp")) return "webp";
  return "jpg";
}

export async function uploadSupabaseServiceImage(userId: string, uri: string, slot: string, sortOrder = 0): Promise<UploadedServiceImage> {
  const blob = await imageReferenceToBlob(uri);
  const mimeType = blob.type || "image/jpeg";
  if (!mimeType.startsWith("image/")) {
    throw new Error("Selected file is not an image");
  }

  const path = `${userId}/${slot}-${Date.now()}-${sortOrder}-${Math.random().toString(36).slice(2, 10)}.${extensionFromMimeType(mimeType)}`;
  const uploaded = await uploadMediaAsset({
    ownerId: userId,
    bucket: "service-media",
    path,
    blob,
    errorLabel: "Could not save service image metadata",
  });

  return { id: uploaded.id, path: uploaded.path, url: await createSignedSupabaseMediaUrl("service-media", uploaded.path) };
}

export async function uploadSupabaseServiceImages(userId: string, uris: string[], slot: string) {
  const uploaded: UploadedServiceImage[] = [];
  for (const [index, uri] of uris.entries()) {
    uploaded.push(await uploadSupabaseServiceImage(userId, uri, slot, index));
  }
  return uploaded;
}
