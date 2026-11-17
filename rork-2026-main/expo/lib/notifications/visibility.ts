import type { AppNotification } from "@/types/domain";
import type { Post } from "@/types/domain";
import type { Event } from "@/types/domain";
import type { UserProfile } from "@/types/domain";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { isPublicEventStatus } from "@/lib/events/publicEventVisibility";
import { canShowProfileId, isOwnProfileId, isProfileHiddenOrBlocked } from "@/lib/safety/profileVisibility";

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
  isLocalEventVisibilityStateLoading?: boolean;
};

function canShowNotificationProfileId(userId: string | undefined, currentUserId: string, liveCurrentUserId: string, profiles: UserProfile[], hiddenProfileIds: string[], blockedProfileIds: string[], isLiveMode: boolean) {
  if (!userId || isOwnProfileId(userId, currentUserId, liveCurrentUserId)) {
    return true;
  }

  if (isProfileHiddenOrBlocked(userId, hiddenProfileIds, blockedProfileIds)) {
    return false;
  }

  if (isLiveMode) {
    return true;
  }

  return canShowProfileId(userId, {
    currentUserId,
    liveCurrentUserId,
    profiles,
    hiddenProfileIds,
    blockedProfileIds,
  });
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
  isLocalEventVisibilityStateLoading = false,
}: NotificationVisibilityInput) {
  if (!canShowNotificationProfileId(notification.userId, currentUserId, liveCurrentUserId, profiles, hiddenProfileIds, blockedProfileIds, isLiveMode)) {
    return false;
  }

  if (notification.entityType === "profile" && notification.entityId && !canShowNotificationProfileId(notification.entityId, currentUserId, liveCurrentUserId, profiles, hiddenProfileIds, blockedProfileIds, isLiveMode)) {
    return false;
  }

  if (notification.entityType === "post" && notification.entityId) {
    const post = posts.find((item) => item.id === notification.entityId);
    if (post && !canShowNotificationProfileId(post.userId, currentUserId, liveCurrentUserId, profiles, hiddenProfileIds, blockedProfileIds, isLiveMode)) {
      return false;
    }
  }

  if (notification.entityType === "question" && notification.entityId) {
    const question = questions.find((item) => item.id === notification.entityId);
    const isOwnQuestion = question && (isSameLiveUserId(question.authorId, currentUserId) || isSameLiveUserId(question.authorId, liveCurrentUserId));
    if (question && question.status !== "published" && !isOwnQuestion) {
      return false;
    }
    if (question && !canShowNotificationProfileId(question.authorId, currentUserId, liveCurrentUserId, profiles, hiddenProfileIds, blockedProfileIds, isLiveMode)) {
      return false;
    }
  }

  if ((notification.type === "event" || notification.entityType === "event") && !isLiveMode) {
    if (isLocalEventVisibilityStateLoading) {
      return false;
    }

    const event = events.find((item) => item.id === notification.entityId);
    if (!event || !isPublicEventStatus(event.status)) {
      return false;
    }
  }

  return true;
}
