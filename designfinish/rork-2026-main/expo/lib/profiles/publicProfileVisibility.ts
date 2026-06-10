import type { UserProfile } from "@/mocks/users";
import type { LocalAdminProfileState } from "@/lib/profiles/localAdminProfileState";

export function applyLocalAdminProfileStateToProfiles(profiles: UserProfile[], adminState?: LocalAdminProfileState) {
  if (!adminState) {
    return profiles;
  }

  return profiles.map((profile) => ({
    ...profile,
    ...(adminState[profile.id] ?? {}),
  }));
}

export function isPublicProfile(profile: UserProfile) {
  return profile.accountStatus !== "suspended" && profile.profileVisibility !== "none";
}

export function getPublicProfiles(profiles: UserProfile[]) {
  return profiles.filter(isPublicProfile);
}
