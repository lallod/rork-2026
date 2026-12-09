import { imageReferenceToBlob } from "@/lib/media/uploadMedia";
import { clearPendingMediaUpload } from "@/lib/media/mediaUploadRecovery";
import { uploadMediaAsset } from "@/lib/media/storage";
import { withPublicationAccount, type PublicationAccount } from "@/lib/api/publicationAccount";

export type UploadedReportImage = {
  id: string;
  path: string;
};

function extensionFromMimeType(mimeType: string) {
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("webp")) return "webp";
  return "jpg";
}

async function uploadReportImage(account: PublicationAccount, uri: string, sortOrder: number): Promise<UploadedReportImage> {
  account.assertCurrent();
  const blob = await imageReferenceToBlob(uri);
  account.assertCurrent();
  const mimeType = blob.type || "image/jpeg";
  if (!mimeType.startsWith("image/")) {
    throw new Error("Selected file is not an image");
  }

  const path = `${account.userId}/report-${Date.now()}-${sortOrder}-${Math.random().toString(36).slice(2, 10)}.${extensionFromMimeType(mimeType)}`;
  const uploaded = await uploadMediaAsset({
    ownerId: account.userId,
    bucket: "reports-media",
    path,
    blob,
    status: "pending",
    errorLabel: "Could not save report media metadata",
    retainRecoveryTracking: true,
    client: account.client,
    assertCurrent: account.assertCurrent,
    // A failed metadata response does not prove the private object is unused.
    canRollback: () => false,
  });
  account.assertCurrent();

  return { id: uploaded.id, path: uploaded.path };
}

export async function uploadSupabaseReportImage(userId: string, uri: string, sortOrder = 0): Promise<UploadedReportImage> {
  return withPublicationAccount(userId, (account) => uploadReportImage(account, uri, sortOrder));
}

export async function uploadSupabaseReportImages(userId: string, uris: string[]) {
  return withPublicationAccount(userId, async (account) => {
    const uploaded: UploadedReportImage[] = [];
    try {
      for (const [index, uri] of uris.entries()) {
        uploaded.push(await uploadReportImage(account, uri, index));
      }
      return uploaded;
    } catch (error) {
      if (uploaded.length > 0) {
        await discardReportImages(account, uploaded).catch(() => undefined);
      }
      throw error;
    }
  });
}

export async function finalizeSupabaseReportImages(images: UploadedReportImage[]) {
  await Promise.all(images.map((image) => clearPendingMediaUpload("reports-media", image.path)));
}

async function discardReportImages(account: PublicationAccount, images: UploadedReportImage[]) {
  if (images.length === 0) return;
  account.assertCurrent();
  if (images.some((image) => !image.path.startsWith(`${account.userId}/`))) throw new Error("Not signed in");
  // The server checks references and owns deletion. Never remove storage first.
  const { data: queuedIds, error: queueError } = await account.client.rpc("queue_unlinked_report_media_for_deletion", {
    target_media_asset_ids: images.map((image) => image.id),
  });
  account.assertCurrent();
  if (queueError) {
    throw new Error(`Could not queue unused report media: ${queueError.message}`);
  }

  if (!Array.isArray(queuedIds)) return;
  await finalizeSupabaseReportImages(images.filter((image) => queuedIds.includes(image.id)));
}

export async function discardSupabaseReportImages(userId: string, images: UploadedReportImage[]) {
  if (images.length === 0) return;
  return withPublicationAccount(userId, (account) => discardReportImages(account, images));
}
