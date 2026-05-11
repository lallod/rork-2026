import type { UserProfile } from "@/mocks/users";
import { isSameLiveUserId } from "@/lib/api/userIds";

export function getFirstShareTarget(currentUser: UserProfile, profiles: UserProfile[]) {
  return profiles.find((profile) => !isSameLiveUserId(profile.id, currentUser.id)) ?? null;
}
