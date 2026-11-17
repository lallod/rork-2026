import { withPublicationAccount } from "@/lib/api/publicationAccount";
import { requireStoryPublication, STORY_RECOVERY_WINDOW_MS, storyUploadPath, type StoryPublicationRecord } from "./storyPublicationJournal";

export async function resolveStoryPublication(record: StoryPublicationRecord, allowPendingUpload = false): Promise<string | null> {
  await requireStoryPublication(record);
  return withPublicationAccount(record.userId, async account => {
    const { data: story, error } = await account.client.from("stories")
      .select("id,author_id,media_asset_id,caption,status,deleted_at,expires_at")
      .eq("id", record.requestId).eq("author_id", record.userId).maybeSingle();
    account.assertCurrent();
    if (error) throw new Error("Could not restore story");
    if (story) {
      if (story.id !== record.requestId || story.author_id !== record.userId || story.media_asset_id !== record.mediaAssetId
        || (story.caption ?? "") !== "" || story.status !== "approved" || story.deleted_at
        || !Number.isFinite(Date.parse(story.expires_at)) || Date.parse(story.expires_at) <= Date.now()) {
        throw new Error("Story is no longer available");
      }
      return story.id;
    }
    if (Date.now() - record.createdAt >= STORY_RECOVERY_WINDOW_MS) throw new Error("Story recovery has expired");
    const { data: asset, error: assetError } = await account.client.from("media_assets")
      .select("id,owner_id,bucket,status,deleted_at,storage_path").eq("id", record.mediaAssetId).eq("owner_id", record.userId).maybeSingle();
    account.assertCurrent();
    if (!assetError && !asset && allowPendingUpload && record.version === 2) return null;
    if (assetError || !asset || asset.id !== record.mediaAssetId || asset.owner_id !== record.userId
      || asset.bucket !== "story-media" || asset.status !== "approved" || asset.deleted_at
      || (record.version === 2 && asset.storage_path !== storyUploadPath(record))) throw new Error("Could not restore story");
    return null;
  });
}
