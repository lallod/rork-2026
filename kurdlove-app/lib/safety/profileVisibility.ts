import { isSameLiveUserId } from "@/lib/api/userIds";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import type { UserProfile } from "@/types/domain";

export type ProfileVisibilityContext = {
  currentUserId: string;
  liveCurrentUserId?: string;
  profiles?: UserProfile[];
  hiddenProfileIds?: string[];
  blockedProfileIds?: string[];
};

export function isOwnProfileId(userId: string | undefined, currentUserId: string, liveCurrentUserId?: string) {
  if (!userId) return false;
  return isSameLiveUserId(userId, currentUserId)
    || Boolean(liveCurrentUserId && isSameLiveUserId(userId, liveCurrentUserId));
}

export function isProfileHiddenOrBlocked(userId: string | undefined, hiddenProfileIds: string[] = [], blockedProfileIds: string[] = []) {
  if (!userId) return false;
  return hiddenProfileIds.some((id) => isSameLiveUserId(id, userId))
    || blockedProfileIds.some((id) => isSameLiveUserId(id, userId));
}

export function canShowProfileId(userId: string | undefined, {
  currentUserId,
  liveCurrentUserId,
  profiles = [],
  hiddenProfileIds = [],
  blockedProfileIds = [],
}: ProfileVisibilityContext) {
  if (!userId || isOwnProfileId(userId, currentUserId, liveCurrentUserId)) {
    return true;
  }

  if (isProfileHiddenOrBlocked(userId, hiddenProfileIds, blockedProfileIds)) {
    return false;
  }

  const profile = profiles.find((item) => isSameLiveUserId(item.id, userId));
  return Boolean(profile && isPublicProfile(profile));
}

export function canMessageProfileId(userId: string | undefined, context: ProfileVisibilityContext) {
  return Boolean(userId) && canShowProfileId(userId, context);
}
