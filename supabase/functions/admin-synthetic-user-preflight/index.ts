import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { createServiceClient, requireActiveAdmin } from "../_shared/supabase.ts";

type JsonObject = Record<string, unknown>;

const requiredProfileFields = [
  "email",
  "display_name",
  "gender",
  "birthday",
  "bio",
  "about",
  "occupation",
  "education",
];

const requiredLocationFields = ["city", "country", "latitude", "longitude"];
const requiredCultureFields = ["region", "hometown", "dialect"];
const requiredDatingFields = ["looking_for", "relationship_status", "min_age", "max_age", "max_distance_km", "gender_preferences"];
const requiredSettingsFields = ["profile_visibility", "discoverable"];

function objectValue(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}

function hasValue(value: unknown) {
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.length > 0;
  return value !== null && value !== undefined;
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function missingFields(prefix: string, source: JsonObject, fields: string[]) {
  return fields.filter((field) => !hasValue(source[field])).map((field) => `${prefix}.${field}`);
}

function validBirthday(value: unknown) {
  if (typeof value !== "string") return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const today = new Date();
  const age = today.getFullYear() - date.getFullYear() - (today < new Date(today.getFullYear(), date.getMonth(), date.getDate()) ? 1 : 0);
  return age >= 18 && age <= 100;
}

function isUnsafeStoragePath(value: unknown) {
  const path = stringValue(value);
  return !path || /^https?:\/\//i.test(path) || /^blob:/i.test(path) || path.includes("..");
}

async function storageObjectExists(
  supabase: ReturnType<typeof createServiceClient>,
  bucket: string,
  storagePath: string,
) {
  const parts = storagePath.split("/").filter(Boolean);
  const fileName = parts.pop();
  const folder = parts.join("/");
  if (!fileName) return false;

  const { data, error } = await supabase.storage
    .from(bucket)
    .list(folder, {
      limit: 100,
      search: fileName,
    });

  if (error) throw error;
  return Boolean(data?.some((item) => item.name === fileName));
}

function validateCandidate(candidate: JsonObject) {
  const profile = objectValue(candidate.profile ?? candidate);
  const location = objectValue(candidate.location ?? candidate.user_location);
  const culture = objectValue(candidate.kurdish_culture ?? candidate.culture);
  const dating = objectValue(candidate.dating_preferences ?? candidate.dating);
  const settings = objectValue(candidate.user_settings ?? candidate.settings);
  const photos = Array.isArray(candidate.profile_photos) ? candidate.profile_photos : [];
  const mediaAssets = Array.isArray(candidate.media_assets) ? candidate.media_assets : [];

  const missing = [
    ...missingFields("profile", profile, requiredProfileFields),
    ...missingFields("location", location, requiredLocationFields),
    ...missingFields("kurdish_culture", culture, requiredCultureFields),
    ...missingFields("dating_preferences", dating, requiredDatingFields),
    ...missingFields("user_settings", settings, requiredSettingsFields),
  ];

  if (!validBirthday(profile.birthday)) missing.push("profile.birthday_valid_age_18_100");
  if (typeof profile.display_name === "string" && profile.display_name.trim().length < 2) missing.push("profile.display_name_2_chars");
  if (typeof profile.bio === "string" && profile.bio.trim().length < 12) missing.push("profile.bio_12_chars");
  if (typeof profile.about === "string" && profile.about.trim().length < 24) missing.push("profile.about_24_chars");
  if (!Array.isArray(profile.interests) || profile.interests.length < 3) missing.push("profile.interests_3_min");

  const hasPrimaryPhoto = photos.some((photo) => {
    const row = objectValue(photo);
    return row.is_primary === true && hasValue(row.storage_path ?? row.media_asset_id);
  });
  if (!photos.length) missing.push("profile_photos.at_least_one");
  if (!hasPrimaryPhoto) missing.push("profile_photos.primary_photo");
  if (!mediaAssets.length) missing.push("media_assets.profile_photo_asset");

  for (const [index, asset] of mediaAssets.map(objectValue).entries()) {
    if (stringValue(asset.bucket) !== "profile-photos") missing.push(`media_assets.${index}.bucket_profile_photos`);
    if (isUnsafeStoragePath(asset.storage_path)) missing.push(`media_assets.${index}.storage_path`);
  }

  for (const [index, photo] of photos.map(objectValue).entries()) {
    if (isUnsafeStoragePath(photo.storage_path)) missing.push(`profile_photos.${index}.storage_path`);
    const storagePath = stringValue(photo.storage_path);
    if (storagePath && !mediaAssets.map(objectValue).some((asset) => stringValue(asset.storage_path) === storagePath)) {
      missing.push(`profile_photos.${index}.matching_media_asset`);
    }
  }

  const warnings = [];
  if (profile.is_synthetic_user !== true) warnings.push("profile.is_synthetic_user should be true for admin-created synthetic users.");
  if (profile.created_from_admin_tool !== true) warnings.push("profile.created_from_admin_tool should be true when created from admin tooling.");
  if (!hasValue(profile.synthetic_source)) warnings.push("profile.synthetic_source is recommended for auditability.");
  if (!hasValue(profile.synthetic_batch_id)) warnings.push("profile.synthetic_batch_id is recommended for batch rollback/review.");

  return {
    isReady: missing.length === 0,
    missing,
    warnings,
    checkedGroups: {
      profile: requiredProfileFields.length,
      location: requiredLocationFields.length,
      kurdish_culture: requiredCultureFields.length,
      dating_preferences: requiredDatingFields.length,
      user_settings: requiredSettingsFields.length,
      profile_photos: photos.length,
      media_assets: mediaAssets.length,
    },
  };
}

async function addStorageReadiness(
  supabase: ReturnType<typeof createServiceClient>,
  candidates: JsonObject[],
  results: Array<ReturnType<typeof validateCandidate> & { index: number }>,
) {
  const checked = new Set<string>();

  for (const [index, candidate] of candidates.entries()) {
    const result = results[index];
    if (!result) continue;
    const mediaAssets = Array.isArray(candidate.media_assets) ? candidate.media_assets.map(objectValue) : [];

    for (const asset of mediaAssets) {
      const bucket = stringValue(asset.bucket) || "profile-photos";
      const storagePath = stringValue(asset.storage_path);
      if (!storagePath || isUnsafeStoragePath(storagePath)) continue;

      const key = `${bucket}/${storagePath}`;
      if (checked.has(key)) continue;
      checked.add(key);

      const exists = await storageObjectExists(supabase, bucket, storagePath);
      if (!exists) {
        result.isReady = false;
        result.missing.push(`Storage object does not exist: ${bucket}/${storagePath}`);
      }
    }
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const auth = await requireActiveAdmin(request);
  if (auth.error) return jsonResponse({ message: auth.error.message }, { status: auth.error.status });
  const { user, supabase } = auth;

  const body = await request.json().catch(() => ({}));
  const candidates = Array.isArray(body.candidates) ? body.candidates : [body.candidate ?? body];
  const results = candidates.map((candidate, index) => ({
    index,
    ...validateCandidate(objectValue(candidate)),
  }));
  await addStorageReadiness(supabase, candidates.map(objectValue), results);

  await supabase.from("admin_actions").insert({
    admin_id: user.id,
    action: "admin_synthetic_user_preflight",
    target_type: "synthetic_user_batch",
    target_id: null,
    metadata: {
      candidate_count: results.length,
      ready_count: results.filter((result) => result.isReady).length,
      blocked_count: results.filter((result) => !result.isReady).length,
    },
  });

  return jsonResponse({
    data: {
      isReady: results.every((result) => result.isReady),
      results,
    },
  });
});
