import type { CreateServiceProfilePayload } from "@/lib/api/services";
import { publicationAttemptId } from "@/lib/api/publicationAttempt";
import { prepareLocalEventCover } from "@/lib/events/localEventCover";
import { isManagedLocalEventCover } from "@/lib/events/localEventCoverOwnership";
import { uploadComposerImage } from "@/lib/media/composerImageUpload";
import { InvalidLiveServiceRecoveryError, requireLiveServiceRecovery, type LiveServiceRecovery, type PendingServiceImage } from "./liveServiceRecovery";

type Lease = { release: () => Promise<void> };
type Sources = { logo: string; cover: string; gallery: string[] };

export async function prepareServiceImageRecovery(payload: CreateServiceProfilePayload, sources: Sources, isCurrent: () => boolean) {
  const leases: Lease[] = [], pendingImages: PendingServiceImage[] = [];
  const release = async () => { for (const lease of leases.splice(0)) await lease.release(); };
  try {
    if (!payload.clientActionId || sources.gallery.length > 8 || !isCurrent()) throw new InvalidLiveServiceRecoveryError();
    const submission = JSON.parse(JSON.stringify(payload)) as CreateServiceProfilePayload;
    const selected = [
      ...(sources.logo ? [{ slot: "logo" as const, uri: sources.logo }] : []),
      ...(sources.cover ? [{ slot: "cover" as const, uri: sources.cover }] : []),
      ...sources.gallery.map(uri => ({ slot: "gallery" as const, uri })),
    ];
    for (const source of selected) {
      const uri = await prepareLocalEventCover(source.uri, { ownerId: payload.userId, isCurrent,
        onPrepared: lease => { leases.push(lease); } });
      if (!isCurrent() || !isManagedLocalEventCover(uri)) throw new InvalidLiveServiceRecoveryError();
      pendingImages.push({ uri, slot: source.slot, assetId: publicationAttemptId(new Map(), "service-image") });
    }
    delete submission.profileImageUrl; delete submission.coverImageUrl; delete submission.galleryImageUrls;
    submission.profileMediaAssetId = pendingImages.find(image => image.slot === "logo")?.assetId;
    submission.coverMediaAssetId = pendingImages.find(image => image.slot === "cover")?.assetId;
    submission.galleryMediaAssetIds = pendingImages.filter(image => image.slot === "gallery").map(image => image.assetId);
    return { submission, pendingImages, release };
  } catch (error) { await release(); throw error; }
}

export async function resumeServiceImages(record: LiveServiceRecovery, isCurrent: () => boolean): Promise<void> {
  await requireLiveServiceRecovery(record, isCurrent);
  for (const image of record.pendingImages ?? []) {
    const leases: Lease[] = [];
    try {
      await requireLiveServiceRecovery(record, isCurrent);
      const key = JSON.stringify([record.ownerId, "service-media", image.slot, image.uri]);
      const uploaded = await uploadComposerImage({ ownerId: record.ownerId, uri: image.uri, bucket: "service-media", slot: image.slot,
        attempts: new Map([[key, image.assetId]]), isCurrent,
        // Only touch the local source when the same asset is not already on the server.
        prepareSource: async () => {
          const uri = await prepareLocalEventCover(image.uri, { ownerId: record.ownerId, isCurrent,
            onPrepared: lease => { leases.push(lease); } });
          if (uri !== image.uri) throw new InvalidLiveServiceRecoveryError();
          return uri;
        },
      });
      if (uploaded.id !== image.assetId) throw new InvalidLiveServiceRecoveryError();
      await requireLiveServiceRecovery(record, isCurrent);
    } finally { for (const lease of leases) await lease.release(); }
  }
}
