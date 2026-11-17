import { withPublicationAccount } from "@/lib/api/publicationAccount";
import { imageReferenceToBlob } from "@/lib/media/uploadMedia";
import { uploadMediaAsset } from "@/lib/media/storage";
import { requireStoryPublication, STORY_RECOVERY_WINDOW_MS, storyUploadPath, type StoryPublicationRecord } from "./storyPublicationJournal";

export async function resumeDirectStoryUpload(record: StoryPublicationRecord, uri: string, isCurrent: () => boolean) {
  await requireStoryPublication(record);
  if (Date.now() - record.createdAt >= STORY_RECOVERY_WINDOW_MS) throw new Error("Story recovery has expired");
  return withPublicationAccount(record.userId, async account => {
    const assertCurrent = () => {
      account.assertCurrent();
      if (!isCurrent()) throw new Error("Not signed in");
    };
    assertCurrent();
    const uploaded = await uploadMediaAsset({
      ownerId: record.userId, bucket: "story-media", path: storyUploadPath(record), status: "approved",
      blob: async () => {
        assertCurrent();
        if (!uri) throw new Error("Story photo needs to be chosen again");
        const blob = await imageReferenceToBlob(uri);
        assertCurrent();
        return blob;
      },
      errorLabel: "Could not save story image metadata",
      resume: { assetId: record.mediaAssetId, client: account.client, assertCurrent,
        validateUploaded: media => {
          if (media.mimeType !== "image/jpeg" || !Number.isSafeInteger(media.byteSize)
            || media.byteSize <= 0 || media.byteSize > 5 * 1024 * 1024) throw new Error("Could not restore story");
        } },
    });
    assertCurrent();
    // Publication needs the asset ID, not a signed display URL. The viewer resolves its own URL.
    return { id: uploaded.id, url: "" };
  });
}
