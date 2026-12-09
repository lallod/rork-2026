import { isMediaPipelineFeatureEnabled } from "@/lib/media/mediaPipelineFlags";
import { supabase } from "@/lib/supabase/client";
import type { PublicationAccount } from "@/lib/api/publicationAccount";
import {
  createSignedSupabaseMediaUrl,
  isSafeExternalMediaUrl,
} from "@/lib/supabase/mediaUrls";

export type ProfilePhotoPurpose = "avatar" | "card" | "full";
export type ProfilePhotoAccessLevel = "full" | "blur";

export type ProfilePhotoReference = {
  id?: string | null;
  storage_path?: string | null;
  external_url?: string | null;
};

export type ResolvedProfilePhoto = {
  photoId: string;
  url: string;
  accessLevel: ProfilePhotoAccessLevel;
  variantKind: string;
  canRequestAccess: boolean;
};

type ResolveProfileMediaResponse = {
  media?: ResolvedProfilePhoto[];
};

const PROFILE_MEDIA_BATCH_SIZE = 50;

function chunkPhotoIds(photoIds: string[]) {
  const chunks: string[][] = [];
  for (let index = 0; index < photoIds.length; index += PROFILE_MEDIA_BATCH_SIZE) {
    chunks.push(photoIds.slice(index, index + PROFILE_MEDIA_BATCH_SIZE));
  }
  return chunks;
}

async function resolveLegacyPhoto(photo: ProfilePhotoReference, account?: PublicationAccount): Promise<ResolvedProfilePhoto> {
  account?.assertCurrent();
  const url = isSafeExternalMediaUrl(photo.external_url)
    ? photo.external_url.trim()
    : await createSignedSupabaseMediaUrl("profile-photos", photo.storage_path, account);
  return {
    photoId: photo.id ?? "",
    url,
    accessLevel: "full",
    variantKind: "legacy",
    canRequestAccess: false,
  };
}

export async function resolveProfilePhotoReferences(
  photos: ProfilePhotoReference[],
  purpose: ProfilePhotoPurpose,
  account?: PublicationAccount,
) {
  account?.assertCurrent();
  if (photos.length === 0) return [];
  const v2Enabled = await isMediaPipelineFeatureEnabled("media_pipeline_v2", account);
  account?.assertCurrent();
  const photoIds = [...new Set(photos.map((photo) => photo.id).filter((id): id is string => Boolean(id)))];

  if (!v2Enabled) {
    const resolved = await Promise.all(photos.map((photo) => resolveLegacyPhoto(photo, account)));
    account?.assertCurrent();
    return resolved;
  }

  const resolvedMedia: ResolvedProfilePhoto[] = [];
  for (const batch of chunkPhotoIds(photoIds)) {
    account?.assertCurrent();
    const { data, error } = await (account?.client ?? supabase).functions.invoke<ResolveProfileMediaResponse>("resolve-profile-media", {
      body: { photoIds: batch, kind: purpose },
    });
    account?.assertCurrent();
    if (error) throw new Error(`Could not resolve private profile photos: ${error.message}`);
    resolvedMedia.push(...(data?.media ?? []));
  }

  const resolvedById = new Map(resolvedMedia.map((item) => [item.photoId, item]));
  return Promise.all(photos.map(async (photo) => {
    if (!photo.id) return resolveLegacyPhoto(photo, account);
    return resolvedById.get(photo.id) ?? {
      photoId: photo.id,
      url: "",
      accessLevel: "blur" as const,
      variantKind: "unavailable",
      canRequestAccess: false,
    };
  }));
}
