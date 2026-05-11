import type { UserProfile } from "@/mocks/users";
import { isSameLiveUserId } from "@/lib/api/userIds";

export function getFirstShareTarget(currentUser: UserProfile, profiles: UserProfile[], excludedProfileIds: string[] = []) {
  return profiles.find((profile) => {
    if (isSameLiveUserId(profile.id, currentUser.id)) return false;
    return !excludedProfileIds.some((excludedId) => isSameLiveUserId(profile.id, excludedId));
  }) ?? null;
}
