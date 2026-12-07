import { supabase } from "@/lib/supabase/client";
import type { PublicationAccount } from "@/lib/api/publicationAccount";
import { isProtectedPostPath } from "@/lib/feed/postAudience";

const SIGNED_MEDIA_URL_TTL_SECONDS = 60 * 60;
const PROFILE_PHOTO_URL_TTL_SECONDS = 5 * 60;
const PROFILE_PHOTOS_BUCKET = "profile-photos";
const SYNTHETIC_PROFILE_PREFIX = "synthetic/";
const SYNTHETIC_AVATAR_COLORS = [
  ["#6D5DF7", "#E85D9E"],
  ["#0F9F8A", "#F2B705"],
  ["#2F80ED", "#27AE60"],
  ["#B83280", "#F2994A"],
  ["#0E7490", "#A855F7"],
  ["#1F7A8C", "#EF476F"],
];

export type SupabaseSignedMediaAsset = {
  bucket?: string | null;
  storage_path?: string | null;
  external_url?: string | null;
  signedUrl?: string | null;
};

export function isSafeExternalMediaUrl(url?: string | null): url is string {
  return Boolean(url && /^https:\/\//i.test(url.trim()));
}

export function isSyntheticProfilePhotoStoragePath(bucket?: string | null, storagePath?: string | null) {
  return bucket === PROFILE_PHOTOS_BUCKET && Boolean(storagePath?.startsWith(SYNTHETIC_PROFILE_PREFIX));
}

function hashSyntheticSeed(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function syntheticLabelFromStoragePath(storagePath: string) {
  const fileName = storagePath.split("/").pop() ?? "KurdLove";
  const withoutExtension = fileName.replace(/\.[a-z0-9]+$/i, "");
  const namePart = withoutExtension.length > 37 ? withoutExtension.slice(37) : withoutExtension;
  const words = namePart
    .replace(/[-_.]+/g, " ")
    .split(" ")
    .map((part) => part.trim())
    .filter(Boolean);
  const label = words.slice(0, 2).join(" ") || "KurdLove";
  return label.replace(/[^\w\s]/g, "").trim() || "KurdLove";
}

export function createSyntheticProfilePhotoDataUrl(storagePath: string) {
  const label = syntheticLabelFromStoragePath(storagePath);
  const initials = label
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "KL";
  const palette = SYNTHETIC_AVATAR_COLORS[hashSyntheticSeed(storagePath) % SYNTHETIC_AVATAR_COLORS.length];
  const [from, to] = palette ?? SYNTHETIC_AVATAR_COLORS[0];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="800" height="800" fill="url(#g)"/><circle cx="400" cy="310" r="132" fill="rgba(255,255,255,0.82)"/><path d="M170 720c35-150 145-232 230-232s195 82 230 232" fill="rgba(255,255,255,0.82)"/><text x="400" y="422" font-family="Arial, sans-serif" font-size="118" font-weight="800" text-anchor="middle" fill="#1F2937">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export async function createSignedSupabaseMediaUrl(bucket?: string | null, storagePath?: string | null, account?: PublicationAccount): Promise<string> {
  account?.assertCurrent();
  if (!bucket || !storagePath) return "";
  if (isProtectedPostPath(bucket, storagePath)) return "";
  if (isSyntheticProfilePhotoStoragePath(bucket, storagePath)) {
    return createSyntheticProfilePhotoDataUrl(storagePath);
  }
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const ttlSeconds = bucket === PROFILE_PHOTOS_BUCKET ? PROFILE_PHOTO_URL_TTL_SECONDS : SIGNED_MEDIA_URL_TTL_SECONDS;
    account?.assertCurrent();
    const { data, error } = await (account?.client ?? supabase).storage.from(bucket).createSignedUrl(storagePath, ttlSeconds);
    account?.assertCurrent();
    if (!error && typeof data?.signedUrl === "string" && data.signedUrl) return data.signedUrl;
    lastError = error ?? new Error("Signed media URL response was empty");
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
  throw lastError;
}

export async function attachSignedSupabaseMediaUrls<T extends SupabaseSignedMediaAsset>(assets: T[], account?: PublicationAccount): Promise<T[]> {
  account?.assertCurrent();
  await Promise.all(assets.map(async (asset) => {
    if (isProtectedPostPath(asset.bucket, asset.storage_path)) {
      asset.signedUrl = "";
      return;
    }
    if (isSafeExternalMediaUrl(asset.external_url)) {
      asset.signedUrl = asset.external_url.trim();
      return;
    }
    if (isSyntheticProfilePhotoStoragePath(asset.bucket, asset.storage_path) && asset.storage_path) {
      asset.signedUrl = createSyntheticProfilePhotoDataUrl(asset.storage_path);
      return;
    }
    if (!asset.bucket || !asset.storage_path) return;
    asset.signedUrl = await createSignedSupabaseMediaUrl(asset.bucket, asset.storage_path, account);
  }));
  account?.assertCurrent();
  return assets;
}

export function resolvedSupabaseMediaUrl(asset?: SupabaseSignedMediaAsset | null): string {
  if (isProtectedPostPath(asset?.bucket, asset?.storage_path)) return "";
  if (isSafeExternalMediaUrl(asset?.external_url)) return asset.external_url.trim();
  return asset?.signedUrl ?? "";
}

export function extractSupabaseStoragePathFromSignedUrl(bucket: string, url: string): string {
  const marker = `/storage/v1/object/sign/${bucket}/`;
  const markerIndex = url.indexOf(marker);
  if (markerIndex === -1) return "";

  const pathWithQuery = url.slice(markerIndex + marker.length);
  const encodedPath = pathWithQuery.split("?")[0] ?? "";
  try {
    return decodeURIComponent(encodedPath);
  } catch {
    return encodedPath;
  }
}
