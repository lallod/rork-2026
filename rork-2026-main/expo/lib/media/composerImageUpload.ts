import { publicationAttemptId } from "@/lib/api/publicationAttempt";
import { withPublicationAccount } from "@/lib/api/publicationAccount";
import { imageReferenceToBlob } from "@/lib/media/uploadMedia";
import { uploadMediaAsset } from "@/lib/media/storage";

type ComposerBucket = "post-media" | "story-media" | "event-media" | "service-media";
type ServiceImageSlot = "logo" | "cover" | "gallery";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function uploadComposerImage({ attempts, ownerId, uri, bucket, slot, restrictedPostId, isCurrent, prepareSource }: {
  attempts: Map<string, string>;
  ownerId: string;
  uri: string;
  bucket: ComposerBucket;
  slot?: ServiceImageSlot;
  restrictedPostId?: string;
  isCurrent: () => boolean;
  prepareSource?: () => Promise<string>;
}) {
  if (!isCurrent()) throw new Error("Not signed in");
  if (!uuid.test(ownerId) || !uri || !["post-media", "story-media", "event-media", "service-media"].includes(bucket)
    || (restrictedPostId !== undefined && (bucket !== "post-media" || !uuid.test(restrictedPostId)))
    || (bucket === "service-media" ? !["logo", "cover", "gallery"].includes(slot ?? "") : slot !== undefined)) throw new Error("Could not upload media");
  // Retain identity before any asynchronous work, even when no upload response arrives.
  const key = restrictedPostId ? JSON.stringify([ownerId, bucket, restrictedPostId, uri])
    : slot ? JSON.stringify([ownerId, bucket, slot, uri]) : JSON.stringify([ownerId, bucket, uri]);
  const assetId = publicationAttemptId(attempts, key);
  if (!uuid.test(assetId)) throw new Error("Could not upload media");
  const path = restrictedPostId ? `${ownerId}/restricted-posts/${restrictedPostId}/${assetId}.jpg` : `${ownerId}/composer-${assetId}.jpg`;
  return withPublicationAccount(ownerId, async account => {
    const assertCurrent = () => {
      account.assertCurrent();
      if (!isCurrent()) throw new Error("Not signed in");
    };
    const inspectAsset = async (required: boolean) => {
      assertCurrent();
      const { data, error } = await account.client.from("media_assets")
        .select("id,owner_id,bucket,storage_path,status,deleted_at").eq("id", assetId).eq("owner_id", ownerId).maybeSingle();
      assertCurrent();
      if (error) throw error;
      if ((!data && required) || (data && (data.id !== assetId || data.owner_id !== ownerId || data.bucket !== bucket
        || data.storage_path !== path || data.status !== "approved" || data.deleted_at))) throw new Error("Could not upload media");
    };
    await inspectAsset(false);
    const uploaded = await uploadMediaAsset({ ownerId, bucket, path, status: "approved",
      blob: async () => {
        assertCurrent();
        const source = prepareSource ? await prepareSource() : uri;
        assertCurrent();
        const blob = await imageReferenceToBlob(source);
        assertCurrent();
        return blob;
      },
      errorLabel: "Could not save media metadata",
      resume: { assetId, client: account.client, assertCurrent,
        ...(restrictedPostId ? { cacheControl: "0", inspectObject: async () => {
          assertCurrent();
          const { data, error } = await account.client.rpc("inspect_restricted_post_upload", {
            post_id_value: restrictedPostId, asset_id_value: assetId,
          });
          assertCurrent();
          if (error || !Array.isArray(data) || data.length > 1) throw new Error("Could not confirm photo upload");
          if (!data.length) return null;
          const row = data[0];
          if (row.mime_type !== "image/jpeg" || !Number.isSafeInteger(row.byte_size)
            || row.byte_size <= 0 || row.byte_size > 5 * 1024 * 1024) throw new Error("Could not confirm photo upload");
          return { path, url: "", byteSize: row.byte_size, mimeType: row.mime_type, provider: "supabase" as const };
        } } : {}),
        validateUploaded: media => {
          if (media.mimeType !== "image/jpeg" || !Number.isSafeInteger(media.byteSize)
            || media.byteSize <= 0 || media.byteSize > 5 * 1024 * 1024) throw new Error("Could not upload media");
        } },
    });
    await inspectAsset(true);
    // The publisher uses the asset ID; signed URLs belong to the display/read path.
    return { id: uploaded.id, path, url: "" };
  });
}
