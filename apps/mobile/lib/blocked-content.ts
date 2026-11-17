import { getPersonById } from "@/constants/mock-data";
import type { AppNotification, CommunityAnswer, CommunityQuestion, FeedPost, PersonCard, PostComment, SavedEntry } from "@/types";

export function isBlockedProfile(blockedUserIds: string[], profileId?: string | null) {
  return Boolean(profileId && blockedUserIds.includes(profileId));
}

export function isBlockedPersonReference(blockedUserIds: string[], personId?: string | null) {
  if (!personId) {
    return false;
  }

  if (blockedUserIds.includes(personId)) {
    return true;
  }

  const person = getPersonById(personId);
  return Boolean(person && blockedUserIds.includes(person.profile.id));
}

export function isBlockedPersonCard(blockedUserIds: string[], person: PersonCard) {
  return isBlockedPersonReference(blockedUserIds, person.id) || isBlockedProfile(blockedUserIds, person.profile.id);
}

export function getBlockedMemberCount(blockedUserIds: string[]) {
  const blockedPersonIds = new Set<string>();

  for (const id of blockedUserIds) {
    const person = getPersonById(id);
    blockedPersonIds.add(person?.id ?? id);
  }

  return blockedPersonIds.size;
}

export function isBlockedQuestion(blockedUserIds: string[], question: CommunityQuestion) {
  return isBlockedProfile(blockedUserIds, question.author.id);
}

export function isBlockedFeedPost(blockedUserIds: string[], post: FeedPost) {
  return isBlockedProfile(blockedUserIds, post.author.id);
}

export function isBlockedAnswer(blockedUserIds: string[], answer: CommunityAnswer) {
  return isBlockedProfile(blockedUserIds, answer.author.id);
}

export function isBlockedComment(blockedUserIds: string[], comment: PostComment) {
  return isBlockedProfile(blockedUserIds, comment.author.id);
}

export function isBlockedNotification(blockedUserIds: string[], notification: AppNotification) {
  if (notification.entityType !== "profile") {
    return false;
  }

  return isBlockedPersonReference(blockedUserIds, notification.entityId) || isBlockedProfile(blockedUserIds, notification.entityId);
}

export function isBlockedSavedEntry(blockedUserIds: string[], entry: SavedEntry) {
  if (entry.entityType !== "person" && entry.entityType !== "profile") {
    return false;
  }

  return isBlockedPersonReference(blockedUserIds, entry.entityId);
}
