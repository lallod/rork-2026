import { audioReferenceToBlob, imageReferenceToBlob } from "@/lib/media/uploadMedia";
import { uploadMediaAsset } from "@/lib/media/storage";
import { createSignedSupabaseMediaUrl } from "@/lib/supabase/mediaUrls";
import { withPublicationAccount, type PublicationAccount } from "@/lib/api/publicationAccount";
import * as Crypto from "expo-crypto";

export type UploadedMessageMedia = {
  id: string;
  path: string;
  url: string;
};

export type UploadedMessageImage = UploadedMessageMedia;

const messageMediaId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type MessageMediaAttempt = Pick<UploadedMessageMedia, "id" | "path">;

export function createPendingMessageImage(userId: string): MessageMediaAttempt {
  if (!messageMediaId.test(userId)) throw new Error("Image attachment failed");
  const id = Crypto.randomUUID();
  return { id, path: `${userId}/outbox-image-${id}.jpg` };
}

export function createPendingMessageAudio(userId: string, uri: string): MessageMediaAttempt {
  if (!messageMediaId.test(userId) || !uri) throw new Error("Voice message failed");
  const id = Crypto.randomUUID();
  const extension = uri.split(/[?#]/)[0].match(/\.(m4a|mp4|webm|wav|mp3|aac)$/i)?.[1].toLowerCase()
    // Blob URLs do not reveal the browser's recording format.
    ?? (uri.startsWith("blob:") ? "audio" : "m4a");
  return { id, path: `${userId}/outbox-voice-${id}.${extension === "mp4" ? "m4a" : extension}` };
}

async function resumeMessageMedia(account: PublicationAccount, uri: string, attempt: MessageMediaAttempt, kind: "image" | "audio") {
  const failure = kind === "image" ? "Image attachment failed" : "Voice message failed";
  const extension = attempt.path.split(".").at(-1) ?? "";
  const validPath = kind === "image" ? attempt.path === `${account.userId}/outbox-image-${attempt.id}.jpg`
    : /^(m4a|webm|wav|mp3|aac|audio)$/.test(extension) && attempt.path === `${account.userId}/outbox-voice-${attempt.id}.${extension}`;
  if (!messageMediaId.test(attempt.id) || !validPath || !uri) {
    throw new Error(failure);
  }
  const inspect = async (required: boolean) => {
    account.assertCurrent();
    const { data, error } = await account.client.from("media_assets")
      .select("id,owner_id,bucket,storage_path,status,deleted_at").eq("id", attempt.id).maybeSingle();
    account.assertCurrent();
    if (error) throw error;
    if ((!data && required) || (data && (data.id !== attempt.id || data.owner_id !== account.userId
      || data.bucket !== "message-media" || data.storage_path !== attempt.path || data.status !== "approved" || data.deleted_at))) {
      throw new Error(failure);
    }
  };
  await inspect(false);
  const uploaded = await uploadMediaAsset({
    ownerId: account.userId, bucket: "message-media", path: attempt.path, status: "approved",
    // A committed upload can be recovered even after the local media cache is gone.
    blob: async () => {
      account.assertCurrent();
      const blob = await (kind === "image" ? imageReferenceToBlob(uri) : audioReferenceToBlob(uri));
      account.assertCurrent();
      return blob;
    },
    errorLabel: kind === "image" ? "Could not save message image metadata" : "Could not save message audio metadata",
    resume: { assetId: attempt.id, client: account.client, assertCurrent: account.assertCurrent,
      validateUploaded: media => {
        const validType = kind === "image" ? media.mimeType === "image/jpeg"
          : media.mimeType.startsWith("audio/") && (extension === "audio" || audioExtensionFromMimeType(media.mimeType) === extension);
        if (!validType || !Number.isSafeInteger(media.byteSize)
          || media.byteSize <= 0 || media.byteSize > 5 * 1024 * 1024) throw new Error(failure);
      } },
  });
  await inspect(true);
  const url = await createSignedSupabaseMediaUrl("message-media", uploaded.path, account);
  account.assertCurrent();
  return { id: uploaded.id, path: uploaded.path, url };
}

function imageExtensionFromMimeType(mimeType: string) {
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("webp")) return "webp";
  return "jpg";
}

function audioExtensionFromMimeType(mimeType: string) {
  if (mimeType.includes("webm")) return "webm";
  if (mimeType.includes("wav")) return "wav";
  if (mimeType.includes("mpeg")) return "mp3";
  if (mimeType.includes("aac")) return "aac";
  return "m4a";
}

async function saveMessageMediaAsset({
  userId,
  blob,
  mimeType,
  extension,
  label,
  account,
}: {
  userId: string;
  blob: Blob;
  mimeType: string;
  extension: string;
  label: "image" | "audio";
  account?: PublicationAccount;
}): Promise<UploadedMessageMedia> {
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${extension}`;
  const uploaded = await uploadMediaAsset({
    ownerId: userId,
    bucket: "message-media",
    path,
    blob,
    errorLabel: `Could not save message ${label} metadata`,
    client: account?.client,
    assertCurrent: account?.assertCurrent,
  });

  account?.assertCurrent();
  const url = await createSignedSupabaseMediaUrl("message-media", uploaded.path, account);
  account?.assertCurrent();
  return { id: uploaded.id, path: uploaded.path, url };
}

export async function uploadSupabaseMessageImage(userId: string, uri: string, isCurrent: () => boolean = () => true, attempt?: MessageMediaAttempt): Promise<UploadedMessageMedia> {
  if (!isCurrent()) throw new Error("Not signed in");
  return withPublicationAccount(userId, async owner => {
    const account = { ...owner, assertCurrent: () => {
      owner.assertCurrent();
      if (!isCurrent()) throw new Error("Not signed in");
    } };
    account.assertCurrent();
    if (attempt) return resumeMessageMedia(account, uri, attempt, "image");
    const blob = await imageReferenceToBlob(uri);
    account.assertCurrent();
    const mimeType = blob.type || "image/jpeg";
    if (!mimeType.startsWith("image/")) {
      throw new Error("Selected file is not an image");
    }

    return saveMessageMediaAsset({
      userId,
      blob,
      mimeType,
      extension: imageExtensionFromMimeType(mimeType),
      label: "image",
      account,
    });
  });
}

export async function uploadSupabaseMessageAudio(userId: string, uri: string, isCurrent: () => boolean = () => true, attempt?: MessageMediaAttempt): Promise<UploadedMessageMedia> {
  if (!isCurrent()) throw new Error("Not signed in");
  return withPublicationAccount(userId, async owner => {
    const account = { ...owner, assertCurrent: () => {
      owner.assertCurrent();
      if (!isCurrent()) throw new Error("Not signed in");
    } };
    account.assertCurrent();
    if (attempt) return resumeMessageMedia(account, uri, attempt, "audio");
    const blob = await audioReferenceToBlob(uri);
    account.assertCurrent();
    const mimeType = blob.type || "audio/mp4";
    if (!mimeType.startsWith("audio/")) throw new Error("Selected file is not audio");
    return saveMessageMediaAsset({
      userId, blob, mimeType, extension: audioExtensionFromMimeType(mimeType), label: "audio", account,
    });
  });
}
