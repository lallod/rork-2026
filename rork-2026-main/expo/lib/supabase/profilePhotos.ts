import * as Crypto from "expo-crypto";
import { SaveFormat } from "expo-image-manipulator";
import { manipulateImageAsync as manipulateAsync } from "@/lib/media/manipulateImage";

import { createAccountSupabaseClient, supabase } from "@/lib/supabase/client";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { imageReferenceToBlob } from "@/lib/media/uploadMedia";
import { releaseSanitizedImage } from "@/lib/media/releaseSanitizedImage";
import { readBlobArrayBuffer } from "@/lib/media/readBlobArrayBuffer";
import { prepareProfilePhotoVariants, type ProfilePhotoVariantKind } from "@/lib/media/imagePicker";
import { isMediaPipelineFeatureEnabled } from "@/lib/media/mediaPipelineFlags";
import { uploadMediaAsset, uploadMediaObjectSet } from "@/lib/media/storage";
import { createSignedSupabaseMediaUrl, extractSupabaseStoragePathFromSignedUrl } from "@/lib/supabase/mediaUrls";

const PROFILE_PHOTOS_BUCKET = "profile-photos";

function extensionFromMimeType(mimeType: string) {
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("webp")) return "webp";
  return "jpg";
}

function digestToHex(value: ArrayBuffer) {
  return Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256Blob(blob: Blob) {
  return digestToHex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, await readBlobArrayBuffer(blob)));
}

type FinalizedVariant = {
  kind: ProfilePhotoVariantKind;
  path: string;
  blob: Blob;
  width: number;
  height: number;
  sha256: string;
};

const PROFILE_PHOTO_VARIANT_BYTE_BUDGETS: Record<ProfilePhotoVariantKind, number> = {
  full: 1024 * 1024,
  card: 512 * 1024,
  avatar: 192 * 1024,
  blur: 64 * 1024,
};

const PROFILE_PHOTO_COMPRESSION_RETRIES = [0.64, 0.52, 0.42, 0.32, 0.24] as const;

async function fitProfilePhotoVariantToBudget(variant: Awaited<ReturnType<typeof prepareProfilePhotoVariants>>[number]) {
  let uri = variant.uri;
  const intermediates = new Set<string>();
  try {
    let blob = await imageReferenceToBlob(uri);
    const byteBudget = PROFILE_PHOTO_VARIANT_BYTE_BUDGETS[variant.kind];

    for (const quality of PROFILE_PHOTO_COMPRESSION_RETRIES) {
      if (blob.size <= byteBudget) break;
      const compressed = await manipulateAsync(uri, [], { compress: quality, format: SaveFormat.JPEG });
      uri = compressed.uri;
      intermediates.add(uri);
      blob = await imageReferenceToBlob(uri);
    }

    if (blob.size > byteBudget) {
      throw new Error(`The ${variant.kind} profile photo could not be reduced to a safe upload size.`);
    }

    return blob.type === "image/jpeg" ? blob : new Blob([blob], { type: "image/jpeg" });
  } finally {
    for (const intermediate of intermediates) releaseSanitizedImage(intermediate, variant.uri);
  }
}

async function authenticatedProfilePhotoOwnerId(requestedUserId: string, accessToken: string) {
  const { data, error } = await supabase.auth.getUser(accessToken);
  if (error || !data.user || requestedUserId !== data.user.id) {
    throw new Error("Your sign-in session could not be verified. Sign in again before uploading photos.");
  }

  return requestedUserId;
}

type PhotoUploadAccount = { userId: string; client: typeof supabase; assertCurrent: () => void };

type PendingProfilePhoto = {
  id: string;
  assetId: string;
  path: string;
  sortOrder: number;
  isPrimary: boolean;
};

export function createProfilePhotoRetryState(ownerId: string) {
  return { ownerId, uploads: new Map<string, PendingProfilePhoto>() };
}

type ProfilePhotoRetryState = ReturnType<typeof createProfilePhotoRetryState>;

async function withProfilePhotoAccount<T>(userId: string, run: (account: PhotoUploadAccount) => Promise<T>) {
  const account = await captureSupabaseAccount(userId);
  try {
    await authenticatedProfilePhotoOwnerId(userId, account.accessToken);
    account.assertCurrent();
    return await run({ userId, client: createAccountSupabaseClient(account.accessToken), assertCurrent: account.assertCurrent });
  } finally {
    account.dispose();
  }
}

async function uploadSupabaseProfilePhotoV2(
  userId: string,
  uri: string,
  sortOrder: number,
  isPrimary: boolean,
  account: PhotoUploadAccount,
) {
  const uploadId = Crypto.randomUUID();
  const prepared = await prepareProfilePhotoVariants(uri);
  try {
    account.assertCurrent();
    const variants: FinalizedVariant[] = [];

    for (const variant of prepared) {
      const blob = await fitProfilePhotoVariantToBudget(variant);
      account.assertCurrent();
      variants.push({
        kind: variant.kind,
        path: `${userId}/v2/${uploadId}/${variant.kind}.jpg`,
        blob,
        width: variant.width,
        height: variant.height,
        sha256: await sha256Blob(blob),
      });
    }

    const full = variants.find((variant) => variant.kind === "full");
    if (!full) throw new Error("Profile photo processing did not create a full image.");
    account.assertCurrent();

    let finalizationAttempted = false;
    return await uploadMediaObjectSet({
      ownerId: userId,
      bucket: PROFILE_PHOTOS_BUCKET,
      client: account.client,
      canRollback: () => !finalizationAttempted,
      assertCurrent: account.assertCurrent,
      objects: variants.map((variant) => ({
        path: variant.path,
        blob: variant.blob,
        cacheControl: "300",
      })),
      persist: async () => {
        account.assertCurrent();
        finalizationAttempted = true;
        const { data, error } = await account.client.rpc("finalize_profile_photo_variant_upload", {
          upload_id_value: uploadId,
          sort_order_value: sortOrder,
          is_primary_value: isPrimary,
          variants_value: variants.map((variant) => ({
            kind: variant.kind,
            storagePath: variant.path,
            mimeType: "image/jpeg",
            byteSize: variant.blob.size,
            pixelWidth: variant.width,
            pixelHeight: variant.height,
            contentSha256: variant.sha256,
          })),
        });
        if (error) throw new Error(`Could not finalize profile photo: ${error.message}`);
        if (!Array.isArray(data) || !data[0]?.profile_photo_id) {
          throw new Error("Profile photo finalization returned an invalid response.");
        }
        return createSignedSupabaseMediaUrl(PROFILE_PHOTOS_BUCKET, full.path, account);
      },
    });
  } finally {
    for (const variant of prepared) releaseSanitizedImage(variant.uri, uri);
  }
}

async function uploadSupabaseProfilePhotoForOwner(userId: string, uri: string, sortOrder: number, isPrimary: boolean, account: PhotoUploadAccount, retryState?: ProfilePhotoRetryState) {
  if (retryState && retryState.ownerId !== userId) throw new Error("Profile photo retry belongs to another account.");
  let pending = retryState?.uploads.get(uri);
  const useV2 = await isMediaPipelineFeatureEnabled("media_pipeline_v2", account);
  account.assertCurrent();
  if (useV2 && !pending) {
    return uploadSupabaseProfilePhotoV2(userId, uri, sortOrder, isPrimary, account);
  }

  if (!pending) {
    const blob = await imageReferenceToBlob(uri);
    account.assertCurrent();
    const mimeType = blob.type || "image/jpeg";
    const path = `${userId}/${Date.now()}-${sortOrder}-${Math.random().toString(36).slice(2, 10)}.${extensionFromMimeType(mimeType)}`;

    const uploaded = await uploadMediaAsset({
      ownerId: userId,
      bucket: PROFILE_PHOTOS_BUCKET,
      path,
      blob,
      errorLabel: "Could not save uploaded photo metadata",
      client: account.client,
      assertCurrent: account.assertCurrent,
    });
    account.assertCurrent();

    pending = { id: Crypto.randomUUID(), assetId: uploaded.id, path: uploaded.path, sortOrder, isPrimary };
    // The draft retains this identity until an uncertain insert can be retried safely.
    retryState?.uploads.set(uri, pending);
  }

  if (isPrimary) {
    const { error: primaryResetError } = await account.client
      .from("profile_photos")
      .update({ is_primary: false })
      .eq("user_id", userId)
      .is("deleted_at", null);
    account.assertCurrent();

    if (primaryResetError) {
      throw new Error(`Could not update primary profile photo: ${primaryResetError.message}`);
    }
  }

  const profilePhotoId = pending.id;
  try {
    const { error: photoError } = await account.client.from("profile_photos").insert({
      id: profilePhotoId,
      user_id: userId,
      media_asset_id: pending.assetId,
      storage_path: pending.path,
      sort_order: pending.sortOrder,
      is_primary: pending.isPrimary,
      status: "approved",
    });
    account.assertCurrent();
    if (photoError) throw new Error(`Could not save profile photo: ${photoError.message}`);
  } catch (error) {
    // A lost per-photo acknowledgement must not orphan an already persisted upload.
    account.assertCurrent();
    const { data: persistedPhoto, error: readbackError } = await account.client
      .from("profile_photos")
      .select("storage_path,media_asset_id,sort_order,is_primary")
      .eq("id", profilePhotoId)
      .eq("user_id", userId)
      .eq("storage_path", pending.path)
      .eq("media_asset_id", pending.assetId)
      .is("deleted_at", null)
      .maybeSingle();
    account.assertCurrent();
    if (readbackError || !persistedPhoto
      || persistedPhoto.storage_path !== pending.path
      || persistedPhoto.media_asset_id !== pending.assetId
      || persistedPhoto.sort_order !== pending.sortOrder
      || persistedPhoto.is_primary !== pending.isPrimary) throw error;
  }

  return createSignedSupabaseMediaUrl(PROFILE_PHOTOS_BUCKET, pending.path, account);
}

export async function uploadSupabaseProfilePhoto(userId: string, uri: string, sortOrder = 0, isPrimary = sortOrder === 0) {
  return withProfilePhotoAccount(userId, async (account) => {
    const result = await uploadSupabaseProfilePhotoForOwner(userId, uri, sortOrder, isPrimary, account);
    account.assertCurrent();
    return result;
  });
}

export async function replaceSupabaseProfilePhotos(
  userId: string,
  uris: string[],
  onProgress?: (uploaded: number, total: number) => void,
  onRetryPhotos?: (uris: string[]) => void,
  retryState?: ProfilePhotoRetryState,
) {
  if (retryState && retryState.ownerId !== userId) throw new Error("Profile photo retry belongs to another account.");
  const photosToUpload = Array.from(new Set(uris.map((uri) => uri.trim()).filter(Boolean))).slice(0, 6);
  if (photosToUpload.length === 0) {
    throw new Error("Choose at least one profile photo before saving.");
  }
  return withProfilePhotoAccount(userId, async (account) => {
  const ownerId = userId;

  const { data: existingPhotos, error: existingPhotosError } = await account.client
    .from("profile_photos")
    .select("storage_path")
    .eq("user_id", ownerId)
    .is("deleted_at", null);
  account.assertCurrent();

  if (existingPhotosError) {
    throw new Error(`Could not load existing profile photos: ${existingPhotosError.message}`);
  }

  const existingPaths = new Set((existingPhotos ?? []).map((photo) => photo.storage_path).filter(Boolean));
  const finalPaths: string[] = [];
  const newlyCreatedPaths: string[] = [];
  const retryPhotos = [...photosToUpload];
  let commitAttempted = false;
  let uploadingUri: string | undefined;

  try {
    for (let index = 0; index < photosToUpload.length; index += 1) {
      account.assertCurrent();
      const existingStoragePath = extractSupabaseStoragePathFromSignedUrl(PROFILE_PHOTOS_BUCKET, photosToUpload[index]);
      if (existingStoragePath && existingPaths.has(existingStoragePath)) {
        finalPaths.push(existingStoragePath);
        onProgress?.(finalPaths.length, photosToUpload.length);
        continue;
      }

      // Keep the current primary active until every selected image is ready.
      uploadingUri = photosToUpload[index];
      const signedUrl = await uploadSupabaseProfilePhotoForOwner(ownerId, uploadingUri, index, false, account, retryState);
      account.assertCurrent();
      const uploadedPath = extractSupabaseStoragePathFromSignedUrl(PROFILE_PHOTOS_BUCKET, signedUrl);
      if (!uploadedPath) throw new Error("Could not verify the uploaded profile photo path.");
      finalPaths.push(uploadedPath);
      newlyCreatedPaths.push(uploadedPath);
      retryPhotos[index] = signedUrl;
      uploadingUri = undefined;
      onProgress?.(finalPaths.length, photosToUpload.length);
    }

    account.assertCurrent();
    commitAttempted = true;
    const matchesReplacement = (rows: unknown) => Array.isArray(rows)
      && rows.length === finalPaths.length
      && rows.every((row, index) => row
        && row.storage_path === finalPaths[index]
        && row.sort_order === index
        && row.is_primary === (index === 0));
    try {
      const { data, error } = await account.client.rpc("commit_profile_photo_replacement", {
        storage_paths_value: finalPaths,
      });
      account.assertCurrent();
      if (error) throw new Error(`Could not publish profile photos: ${error.message}`);
      if (!matchesReplacement(data)) {
        throw new Error("Profile photo replacement returned an incomplete result.");
      }
    } catch (error) {
      // A lost acknowledgement must not trigger a new upload when the intended set is already active.
      account.assertCurrent();
      const { data: persistedPhotos, error: readbackError } = await account.client
        .from("profile_photos")
        .select("storage_path,sort_order,is_primary")
        .eq("user_id", ownerId)
        .is("deleted_at", null)
        .order("sort_order", { ascending: true });
      account.assertCurrent();
      if (readbackError || !matchesReplacement(persistedPhotos)) throw error;
    }

    const urls = await Promise.all(finalPaths.map((path) => createSignedSupabaseMediaUrl(PROFILE_PHOTOS_BUCKET, path, account)));
    account.assertCurrent();
    retryState?.uploads.clear();
    return urls;
  } catch (error) {
    // Keep completed uploads and the uncertain insert identity for an explicit retry.
    if (commitAttempted || (uploadingUri && retryState?.uploads.has(uploadingUri))) {
      account.assertCurrent();
      // Retain completed uploads for a later explicit retry, without claiming the save succeeded.
      onRetryPhotos?.([...retryPhotos]);
    } else if (newlyCreatedPaths.length > 0) {
      await account.client
        .from("profile_photos")
        .update({ deleted_at: new Date().toISOString(), is_primary: false })
        .eq("user_id", ownerId)
        .in("storage_path", newlyCreatedPaths)
        .is("deleted_at", null)
        .then(() => undefined, () => undefined);
      for (const [uri, pending] of retryState?.uploads ?? []) {
        if (newlyCreatedPaths.includes(pending.path)) retryState?.uploads.delete(uri);
      }
    }
    throw error;
  }
  });
}
