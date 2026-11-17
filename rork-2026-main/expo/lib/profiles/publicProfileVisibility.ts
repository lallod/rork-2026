import type { UserProfile } from "@/types/domain";
import { getProfileCompletionReport } from "@/lib/profiles/profileCompletion";

export function isPublicProfile(profile: UserProfile) {
  return getProfileCompletionReport(profile).canAppearInSwipe;
}

export function getPublicProfiles(profiles: UserProfile[]) {
  return profiles.filter(isPublicProfile);
}
