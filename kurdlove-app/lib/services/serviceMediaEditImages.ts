import { publicationAttemptId } from "@/lib/api/publicationAttempt";
import { Platform } from "react-native";
import { parsePendingServiceMedia, normalizeServiceMedia, type PendingServiceMedia, type ServiceMedia } from "@/lib/api/serviceMediaEditing";
import { prepareLocalEventCover } from "@/lib/events/localEventCover";
import { isManagedLocalEventCover } from "@/lib/events/localEventCoverOwnership";
import { uploadComposerImage } from "@/lib/media/composerImageUpload";
import { InvalidServiceMediaEditRecoveryError, requireServiceMediaEditRecovery, type ServiceMediaEditRecovery, type PendingServiceImage } from "./serviceMediaEditRecovery";

export type ServiceEditImage = { assetId: string | null; uri: string };
export type ServiceEditImages = { logo: ServiceEditImage | null; cover: ServiceEditImage | null; gallery: ServiceEditImage[] };
type Lease = { release: () => Promise<void> };
export function serviceEditImages(value: ServiceMedia, urls: Record<string, string>): ServiceEditImages {
  const image = (assetId: string): ServiceEditImage => ({ assetId, uri: urls[assetId] ?? "" });
  return { logo: value.logoId ? image(value.logoId) : null, cover: value.coverId ? image(value.coverId) : null, gallery: value.galleryIds.map(image) };
}
export async function prepareServiceMediaEdit(original: PendingServiceMedia, images: ServiceEditImages, isCurrent: () => boolean, attempts = new Map<string, string>()) {
  const snapshot = parsePendingServiceMedia(original, original.id, original.ownerId);
  const old = new Set([snapshot.logoId, snapshot.coverId, ...snapshot.galleryIds]);
  const leases: Lease[] = [], pendingImages: PendingServiceImage[] = [];
  const release = async () => { for (const lease of leases.splice(0)) await lease.release(); };
  const prepare = async (image: ServiceEditImage | null, slot: PendingServiceImage["slot"]) => {
    if (!isCurrent()) throw new InvalidServiceMediaEditRecoveryError();
    if (!image) return null;
    if (image.assetId) {
      if (!old.has(image.assetId)) throw new InvalidServiceMediaEditRecoveryError();
      return image.assetId;
    }
    if (Platform.OS === "web") {
      const uploaded = await uploadComposerImage({ ownerId: original.ownerId, uri: image.uri, bucket: "service-media", slot, attempts, isCurrent });
      if (!isCurrent()) throw new InvalidServiceMediaEditRecoveryError();
      return uploaded.id;
    }
    const uri = await prepareLocalEventCover(image.uri, { ownerId: original.ownerId, isCurrent, onPrepared: lease => { leases.push(lease); } });
    if (!isCurrent() || !isManagedLocalEventCover(uri)) throw new InvalidServiceMediaEditRecoveryError();
    const assetId = publicationAttemptId(new Map(), "service-media-edit");
    pendingImages.push({ uri, slot, assetId });
    return assetId;
  };
  try {
    if (images.gallery.length > 8) throw new InvalidServiceMediaEditRecoveryError();
    const logoId = await prepare(images.logo, "logo"), coverId = await prepare(images.cover, "cover"), galleryIds: string[] = [];
    for (const image of images.gallery) {
      const id = await prepare(image, "gallery");
      if (!id) throw new InvalidServiceMediaEditRecoveryError();
      galleryIds.push(id);
    }
    return { ownerId: original.ownerId, original: snapshot, desired: normalizeServiceMedia({ logoId, coverId, galleryIds }), pendingImages, release };
  } catch (error) { await release(); throw error; }
}
export async function resumeServiceMediaEditImages(record: ServiceMediaEditRecovery, isCurrent: () => boolean): Promise<void> {
  await requireServiceMediaEditRecovery(record, isCurrent);
  for (const image of record.pendingImages) {
    const leases: Lease[] = [];
    try {
      await requireServiceMediaEditRecovery(record, isCurrent);
      const key = JSON.stringify([record.ownerId, "service-media", image.slot, image.uri]);
      const uploaded = await uploadComposerImage({ ownerId: record.ownerId, uri: image.uri, bucket: "service-media", slot: image.slot,
        attempts: new Map([[key, image.assetId]]), isCurrent,
        prepareSource: async () => {
          const uri = await prepareLocalEventCover(image.uri, { ownerId: record.ownerId, isCurrent, onPrepared: lease => { leases.push(lease); } });
          if (uri !== image.uri) throw new InvalidServiceMediaEditRecoveryError();
          return uri;
        },
      });
      if (uploaded.id !== image.assetId) throw new InvalidServiceMediaEditRecoveryError();
      await requireServiceMediaEditRecovery(record, isCurrent);
    } finally { for (const lease of leases) await lease.release(); }
  }
}
