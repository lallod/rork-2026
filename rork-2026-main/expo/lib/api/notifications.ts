import { apiClient, withApiQuery } from "@/lib/api/client";
import { AppNotification } from "@/mocks/notifications";

type LiveNotificationType = "answer" | "follow" | "connect" | "event" | "service" | "like" | "comment" | "question" | "post";

interface LiveNotification {
  id: string;
  userId: string;
  type: LiveNotificationType;
  entityType?: "question" | "event" | "service" | "profile" | "post";
  entityId?: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  entityTitle?: string;
  entityMeta?: string;
  entityAvatar?: string;
}

interface NotificationsResponse {
  data: LiveNotification[];
}

function toAppNotification(item: LiveNotification): AppNotification {
  const userName = getNotificationDisplayName(item);
  return {
    id: item.id,
    type: mapNotificationType(item.type),
    userId: normalizeEntityUserId(item),
    userName,
    userAvatar: item.entityAvatar ?? "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=200&q=80",
    message: item.body || item.title,
    timeAgo: formatTimeAgo(item.createdAt),
    read: item.read,
    entityType: item.entityType,
    entityId: item.entityId,
    entityTitle: item.entityTitle,
    entityMeta: item.entityMeta,
  };
}

function getNotificationDisplayName(item: LiveNotification) {
  const actorName = extractLeadingActorName(item.body) ?? extractLeadingActorName(item.title);
  if (actorName) {
    return actorName;
  }

  if (item.entityType === "profile" && item.entityTitle) {
    return item.entityTitle;
  }

  if ((item.type === "event" || item.type === "service") && item.entityTitle) {
    return item.entityTitle;
  }

  return item.title.split(" ")[0] || "KurdLove";
}

function extractLeadingActorName(value: string) {
  const match = value.match(/^(.+?)\s+(answered|followed|connected with|connected|liked|loved|commented|mentioned|sent|matched)\b/i);
  const name = match?.[1]?.trim();
  if (!name || name.toLowerCase() === "you") {
    return null;
  }

  return name;
}

function mapNotificationType(type: LiveNotificationType): AppNotification["type"] {
  if (type === "event") return "event";
  if (type === "follow") return "follow";
  if (type === "like") return "like";
  if (type === "comment" || type === "answer" || type === "question" || type === "post") return "comment";
  if (type === "connect") return "match";
  if (type === "service") return "service";
  return "mention";
}

function normalizeEntityUserId(item: LiveNotification) {
  if (item.entityType === "profile" && item.entityId) {
    return item.entityId.replace(/^u/, "");
  }

  return item.userId.replace(/^u/, "") || "1";
}

function formatTimeAgo(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Just now";
  }

  const diffMinutes = Math.max(1, Math.round((Date.now() - date.getTime()) / 60_000));
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${Math.round(diffHours / 24)}d ago`;
}

export async function fetchLiveNotifications(userId: string, limit = 50): Promise<AppNotification[]> {
  void userId;
  const payload = await apiClient.get<NotificationsResponse>(withApiQuery("/api/notifications", { limit }));
  if (!Array.isArray(payload.data)) {
    throw new Error("Invalid notifications payload");
  }

  return payload.data.map(toAppNotification);
}

export async function markLiveNotificationsRead(notificationId: string | undefined, userId: string): Promise<AppNotification[]> {
  void userId;
  const payload = await apiClient.post<NotificationsResponse>("/api/notifications/read", { notificationId });
  if (!Array.isArray(payload.data)) {
    throw new Error("Invalid notification read payload");
  }

  return payload.data.map(toAppNotification);
}
