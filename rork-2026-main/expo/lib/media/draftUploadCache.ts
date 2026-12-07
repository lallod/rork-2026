export type DraftUploadedImage = { id: string; path: string; url: string };

// Scoped to one mounted account/form. Keep original URIs in the form and reuse
// acknowledged media IDs, including earlier images in a partially failed batch.
export async function reuseDraftUpload(
  cache: Map<string, DraftUploadedImage>,
  key: string,
  upload: () => Promise<DraftUploadedImage>,
  isCurrent: () => boolean,
): Promise<DraftUploadedImage> {
  if (!isCurrent()) throw new Error("Not signed in");
  const existing = cache.get(key);
  if (existing) return existing;
  const uploaded = await upload();
  if (!isCurrent()) throw new Error("Not signed in");
  cache.set(key, uploaded);
  return uploaded;
}
