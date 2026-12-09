import type { UserProfile } from "@/types/domain";
import { createLocalProfileStore, isLocalProfileRecord, type LocalProfileGuard } from "./localProfileStorage";

const LOCAL_PROFILES_STORAGE_KEY = "kurdlove_local_profiles";

function isLocalProfile(value: unknown): value is UserProfile {
  if (!isLocalProfileRecord(value)) {
    return false;
  }

  const profile = value as Partial<UserProfile>;
  return typeof profile.id === "string"
    && typeof profile.name === "string"
    && typeof profile.age === "number"
    && typeof profile.gender === "string"
    && typeof profile.location === "string"
    && typeof profile.avatar === "string"
    && Array.isArray(profile.photos)
    && Array.isArray(profile.interests)
    && Boolean(profile.kurdishCulture)
    && Boolean(profile.dating);
}

const store = createLocalProfileStore<UserProfile[]>(LOCAL_PROFILES_STORAGE_KEY, 2_000_000,
  value => Array.isArray(value) && value.every(isLocalProfile) ? value : null, () => false);

export async function fetchLocalProfiles(isCurrent?: LocalProfileGuard): Promise<UserProfile[]> {
  return await store.read(isCurrent) ?? [];
}
