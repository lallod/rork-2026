import type { AppNotification } from "@/mocks/notifications";
import type { Post } from "@/mocks/posts";
import type { Event } from "@/mocks/events";
import type { UserProfile } from "@/mocks/users";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { isPublicEventStatus } from "@/lib/events/publicEventVisibility";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";

type NotificationQuestion = {
  id: string;
  authorId: string;
  status?: string;
};

type NotificationVisibilityInput = {
  notification: AppNotification;
  currentUserId: string;
  liveCurrentUserId: string;
  profiles: UserProfile[];
  posts?: Post[];
  questions?: NotificationQuestion[];
  events?: Event[];
  hiddenProfileIds?: string[];
  blockedProfileIds?: string[];
  isLiveMode: boolean;
  isLocalEventAdminStateLoading?: boolean;
};

function isUserHiddenOrBlocked(userId: string, hiddenProfileIds: string[], blockedProfileIds: string[]) {
  return hiddenProfileIds.some((id) => isSameLiveUserId(id, userId))
    || blockedProfileIds.some((id) => isSameLiveUserId(id, userId));
}

function canShowNotificationProfileId(userId: string | undefined, currentUserId: string, liveCurrentUserId: string, profiles: UserProfile[], hiddenProfileIds: string[], blockedProfileIds: string[]) {
  if (!userId || isSameLiveUserId(userId, currentUserId) || isSameLiveUserId(userId, liveCurrentUserId)) {
    return true;
  }
  if (isUserHiddenOrBlocked(userId, hiddenProfileIds, blockedProfileIds)) {
    return false;
  }

  const profile = profiles.find((item) => isSameLiveUserId(item.id, userId));
  return !profile || isPublicProfile(profile);
}

export function isNotificationVisible({
  notification,
  currentUserId,
  liveCurrentUserId,
  profiles,
  posts = [],
  questions = [],
  events = [],
  hiddenProfileIds = [],
  blockedProfileIds = [],
  isLiveMode,
  isLocalEventAdminStateLoading = false,
}: NotificationVisibilityInput) {
  if (!canShowNotificationProfileId(notification.userId, currentUserId, liveCurrentUserId, profiles, hiddenProfileIds, blockedProfileIds)) {
    return false;
  }

  if (notification.entityType === "profile" && notification.entityId && !canShowNotificationProfileId(notification.entityId, currentUserId, liveCurrentUserId, profiles, hiddenProfileIds, blockedProfileIds)) {
    return false;
  }

  if (notification.entityType === "post" && notification.entityId) {
    const post = posts.find((item) => item.id === notification.entityId);
    if (post && !canShowNotificationProfileId(post.userId, currentUserId, liveCurrentUserId, profiles, hiddenProfileIds, blockedProfileIds)) {
      return false;
    }
  }

  if (notification.entityType === "question" && notification.entityId) {
    const question = questions.find((item) => item.id === notification.entityId);
    const isOwnQuestion = question && isSameLiveUserId(question.authorId, currentUserId);
    if (question && question.status !== "published" && !isOwnQuestion) {
      return false;
    }
    if (question && !canShowNotificationProfileId(question.authorId, currentUserId, liveCurrentUserId, profiles, hiddenProfileIds, blockedProfileIds)) {
      return false;
    }
  }

  if ((notification.type === "event" || notification.entityType === "event") && notification.entityId && !isLiveMode) {
    if (isLocalEventAdminStateLoading) {
      return false;
    }

    const event = events.find((item) => item.id === notification.entityId);
    if (event && !isPublicEventStatus(event.status)) {
      return false;
    }
  }

  return true;
}
