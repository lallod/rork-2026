import type { UserProfile } from "@/types/domain";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";

export function getFirstShareTarget(currentUser: UserProfile, profiles: UserProfile[], excludedProfileIds: string[] = [], allowedProfileIds?: string[]) {
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const allowedProfileIdSet = allowedProfileIds
    ? new Set(allowedProfileIds.map((profileId) => toLiveUserId(profileId)))
    : null;
  return profiles.find((profile) => {
    const liveProfileId = toLiveUserId(profile.id);
    if (isSameLiveUserId(profile.id, currentUser.id) || isSameLiveUserId(profile.id, liveCurrentUserId)) return false;
    if (allowedProfileIdSet && !allowedProfileIdSet.has(liveProfileId)) return false;
    if (!isPublicProfile(profile)) return false;
    return !excludedProfileIds.some((excludedId) => isSameLiveUserId(profile.id, excludedId));
  }) ?? null;
}
