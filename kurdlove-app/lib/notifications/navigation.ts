import { router } from "expo-router";
import { openChat } from "@/lib/routing/chat";
import type { AppNotification } from "@/types/domain";

type NotificationNavigationData = {
  type?: unknown;
  entityType?: unknown;
  entityId?: unknown;
  actorId?: unknown;
  conversationId?: unknown;
  notificationId?: unknown;
  eventUpdateId?: unknown;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function safeUuid(value: unknown) {
  return typeof value === "string" && UUID_PATTERN.test(value) ? value : undefined;
}

function safeType(value: unknown) {
  return typeof value === "string" ? value.slice(0, 40) : "";
}

export function openNotificationDestination(input: NotificationNavigationData & { userName?: string }) {
  const type = safeType(input.type);
  const entityType = safeType(input.entityType);
  const entityId = safeUuid(input.entityId);
  const actorId = safeUuid(input.actorId);
  const conversationId = safeUuid(input.conversationId);
  const profileId = entityType === "profile" ? entityId : actorId;

  if ((conversationId || type === "match" || type === "message") && profileId) {
    openChat({ userId: profileId, userName: input.userName });
    return;
  }
  if (entityType === "event" && entityId) {
    router.push({ pathname: safeUuid(input.eventUpdateId) ? "/event-updates" : "/event-detail", params: { eventId: entityId } });
    return;
  }
  if (entityType === "service" && entityId) {
    router.push({ pathname: "/service-profile", params: { providerId: entityId } });
    return;
  }
  if (entityType === "post" && entityId) {
    router.push({ pathname: "/post-detail", params: { postId: entityId } });
    return;
  }
  if (entityType === "question" && entityId) {
    router.push({ pathname: "/question-detail", params: { questionId: entityId } });
    return;
  }
  if (profileId && ["follow", "connect", "match", "message", "like", "comment", "mention", "superlike"].includes(type)) {
    router.push({ pathname: "/user-profile", params: { userId: profileId, source: "notification" } });
    return;
  }
  if (type === "event") {
    router.push("/events");
    return;
  }
  if (type === "service") {
    router.push("/services");
    return;
  }
  router.navigate("/notifications");
}

export function openAppNotification(notification: AppNotification) {
  openNotificationDestination({
    type: notification.type,
    entityType: notification.entityType,
    entityId: notification.entityId,
    eventUpdateId: notification.eventUpdateId,
    actorId: notification.userId,
    userName: notification.userName,
  });
}

export function notificationIdFromData(data: NotificationNavigationData) {
  const value = data.notificationId;
  return safeUuid(value) ?? (typeof value === "string" && /^c[a-z0-9]{24}$/.test(value) ? value : undefined);
}
