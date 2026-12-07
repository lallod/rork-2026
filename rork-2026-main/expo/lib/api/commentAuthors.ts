import type { PublicationAccount } from "./publicationAccount";
import type { LivePostComment } from "./social";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const invalid = () => new Error("Could not load comments");
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
};
const uuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const date = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function rows(data: unknown, limit = 100): Record<string, unknown>[] {
  if (!Array.isArray(data) || data.length > limit) throw invalid();
  return data.map(record);
}

function mediaUrl(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw invalid();
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) throw invalid();
    return url.href;
  } catch { throw invalid(); }
}

export async function fetchCommentAuthors(authorIds: string[], account: PublicationAccount) {
  const authors = new Map<string, NonNullable<LivePostComment["author"]>>();
  if (!authorIds.length) return authors;
  account.assertCurrent();
  const { data, error } = await account.client.from("profiles")
    .select("user_id,display_name,status,profile_completed_at,completion_score,is_synthetic_user,deleted_at")
    .in("user_id", authorIds).eq("status", "active").not("profile_completed_at", "is", null)
    .gte("completion_score", 70).eq("is_synthetic_user", false).is("deleted_at", null);
  account.assertCurrent();
  if (error) throw error;
  for (const profile of rows(data, authorIds.length)) {
    if (!uuid(profile.user_id) || !authorIds.includes(profile.user_id) || authors.has(profile.user_id)
      || (profile.display_name != null && typeof profile.display_name !== "string")
      || profile.status !== "active" || !date(profile.profile_completed_at)
      || !count(profile.completion_score) || profile.completion_score < 70 || profile.completion_score > 100
      || profile.is_synthetic_user !== false || profile.deleted_at !== null) throw invalid();
    authors.set(profile.user_id, { id: profile.user_id, name: profile.display_name?.trim() || "KurdLove member", avatar: "" });
  }
  if (!authors.size) return authors;
  // Only request photos after the visible author set is known; do not sign hidden authors' media.
  const photos = await account.client.from("profile_photos")
    .select("user_id,storage_path,external_url,is_primary,status,deleted_at")
    .in("user_id", [...authors.keys()]).eq("is_primary", true).eq("status", "approved").is("deleted_at", null);
  account.assertCurrent();
  if (photos.error) throw photos.error;
  const seen = new Set<string>();
  const validatedPhotos = rows(photos.data, authors.size).map((photo) => {
    if (!uuid(photo.user_id) || !authors.has(photo.user_id) || seen.has(photo.user_id)
      || photo.is_primary !== true || photo.status !== "approved" || photo.deleted_at !== null
      || (photo.storage_path != null && typeof photo.storage_path !== "string")) throw invalid();
    seen.add(photo.user_id);
    const externalUrl = mediaUrl(photo.external_url);
    const path = photo.storage_path;
    if (!externalUrl && path && (typeof path !== "string" || !path.startsWith(`${photo.user_id}/`)
      || path.split("/").some((part) => !part || part === "." || part === "..") || /[\\%?#]/.test(path))) throw invalid();
    return { userId: photo.user_id, externalUrl, path: typeof path === "string" ? path : "" };
  });
  await Promise.all(validatedPhotos.map(async (photo) => {
    let avatar = photo.externalUrl;
    if (!avatar && photo.path) {
      account.assertCurrent();
      const signed = await account.client.storage.from("profile-photos").createSignedUrl(photo.path, 300);
      account.assertCurrent();
      if (signed.error) throw signed.error;
      avatar = mediaUrl(signed.data?.signedUrl);
      if (!avatar) throw invalid();
    }
    authors.get(photo.userId)!.avatar = avatar;
  }));
  return authors;
}
