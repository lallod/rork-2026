import { imageReferenceToBlob } from "@/lib/media/uploadMedia";
import { uploadMediaAsset } from "@/lib/media/storage";
import { createSignedSupabaseMediaUrl } from "@/lib/supabase/mediaUrls";

export type UploadedEventImage = {
  id: string;
  path: string;
  url: string;
};

function extensionFromMimeType(mimeType: string) {
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("webp")) return "webp";
  return "jpg";
}

export async function uploadSupabaseEventImage(userId: string, uri: string): Promise<UploadedEventImage> {
  const blob = await imageReferenceToBlob(uri);
  const mimeType = blob.type || "image/jpeg";
  if (!mimeType.startsWith("image/")) {
    throw new Error("Selected file is not an image");
  }

  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${extensionFromMimeType(mimeType)}`;
  const uploaded = await uploadMediaAsset({
    ownerId: userId,
    bucket: "event-media",
    path,
    blob,
    errorLabel: "Could not save event image metadata",
  });

  return { id: uploaded.id, path: uploaded.path, url: await createSignedSupabaseMediaUrl("event-media", uploaded.path) };
}
