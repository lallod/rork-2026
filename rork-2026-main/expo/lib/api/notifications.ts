import { requestJson, withApiQuery } from "@/lib/api/client";
import { capturePushApiAccount } from "@/lib/api/push";
import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import type { AppNotification } from "@/types/domain";

type LiveNotificationType = "answer" | "follow" | "connect" | "match" | "message" | "event" | "service" | "like" | "comment" | "question" | "post";

interface LiveNotification {
  id: string;
  userId: string;
  actorId?: string;
  conversationId?: string;
  eventUpdateId?: string;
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

type NotificationRow = {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string | null;
  data: Record<string, unknown> | null;
  read_at: string | null;
  created_at: string;
};

function toLiveNotification(row: NotificationRow): LiveNotification {
  const data = row.data ?? {};
  const entityType = typeof data.entityType === "string" ? data.entityType : undefined;
  return {
    id: row.id,
    userId: row.user_id,
    actorId: typeof data.actorId === "string" ? data.actorId : undefined,
    conversationId: typeof data.conversationId === "string" ? data.conversationId : undefined,
    eventUpdateId: data.kind === "organizer_update" && typeof data.eventUpdateId === "string" ? data.eventUpdateId : undefined,
    type: normalizeNotificationType(row.type),
    entityType: entityType === "question" || entityType === "event" || entityType === "service" || entityType === "profile" || entityType === "post" ? entityType : undefined,
    entityId: typeof data.entityId === "string" ? data.entityId : undefined,
    title: row.title,
    body: row.body ?? "",
    createdAt: row.created_at,
    read: Boolean(row.read_at),
    entityTitle: typeof data.entityTitle === "string" ? data.entityTitle : undefined,
    entityMeta: typeof data.entityMeta === "string" ? data.entityMeta : undefined,
    entityAvatar: typeof data.entityAvatar === "string" ? data.entityAvatar : undefined,
  };
}

function normalizeNotificationType(type: string): LiveNotificationType {
  if (type === "answer" || type === "follow" || type === "connect" || type === "match" || type === "message" || type === "event" || type === "service" || type === "like" || type === "comment" || type === "question" || type === "post") {
    return type;
  }
  return "post";
}

function toAppNotification(item: LiveNotification): AppNotification {
  const userName = getNotificationDisplayName(item);
  return {
    id: item.id,
    type: mapNotificationType(item.type),
    userId: normalizeEntityUserId(item),
    userName,
    userAvatar: item.entityAvatar ?? "",
    message: item.body || item.title,
    timeAgo: formatTimeAgo(item.createdAt),
    createdAt: item.createdAt,
    read: item.read,
    entityType: item.entityType,
    entityId: item.entityId,
    entityTitle: item.entityTitle,
    entityMeta: item.entityMeta,
    eventUpdateId: item.eventUpdateId,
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
  const match = value.match(/^(.+?)\s+(answered|followed|connected with|connected|liked|loved|commented|mentioned|sent|matched|reviewed|wants|accepted|contacted|RSVP)\b/i);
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
  if (type === "message") return "message";
  if (type === "connect" || type === "match") return "match";
  if (type === "service") return "service";
  return "mention";
}

function normalizeEntityUserId(item: LiveNotification) {
  if (item.actorId) {
    return item.actorId;
  }

  if (item.entityType === "profile" && item.entityId) {
    return item.entityId;
  }

  return item.userId || "u1";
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

async function getSupabaseNotificationUserId(expectedUserId?: string) {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.id || (expectedUserId !== undefined && data.user.id !== expectedUserId)) {
    throw new Error("You must be signed in to access notifications");
  }
  const { data: current, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || current.session?.user.id !== data.user.id) {
    throw new Error("You must be signed in to access notifications");
  }
  return data.user.id;
}

function ownedApiNotifications(payload: NotificationsResponse, userId: string) {
  if (!Array.isArray(payload?.data) || payload.data.some((item) => !item || item.userId !== userId
    || typeof item.id !== "string" || !item.id || typeof item.type !== "string"
    || typeof item.title !== "string" || typeof item.body !== "string"
    || typeof item.createdAt !== "string" || typeof item.read !== "boolean")) {
    throw new Error("Invalid notifications payload");
  }
  return payload.data;
}

async function fetchOwnedApiNotifications(userId: string, limit: number) {
  const account = await capturePushApiAccount(userId);
  account.assertCurrent();
  const payload = await requestJson<NotificationsResponse>(withApiQuery("/api/notifications", { limit }), { headers: account.headers });
  account.assertCurrent();
  return ownedApiNotifications(payload, userId);
}

async function markOwnedApiNotificationsRead(notificationId: string | undefined, userId: string) {
  const account = await capturePushApiAccount(userId);
  account.assertCurrent();
  const payload = await requestJson<NotificationsResponse>("/api/notifications/read", {
    method: "POST", headers: account.headers, body: JSON.stringify({ notificationId }),
  });
  account.assertCurrent();
  return ownedApiNotifications(payload, userId);
}

export async function fetchLiveNotifications(userId: string, limit = 50): Promise<AppNotification[]> {
  if (isSupabaseAuthEnabled()) {
    const targetUserId = await getSupabaseNotificationUserId(userId);
    const { data, error } = await supabase
      .from("notifications")
      .select("id,user_id,type,title,body,data,read_at,created_at")
      .eq("user_id", targetUserId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    await getSupabaseNotificationUserId(targetUserId);
    return ((data ?? []) as NotificationRow[]).map(toLiveNotification).map(toAppNotification);
  }

  return (await fetchOwnedApiNotifications(userId, limit)).map(toAppNotification);
}

export async function markLiveNotificationsRead(notificationId: string | undefined, userId: string): Promise<AppNotification[]> {
  if (notificationId !== undefined && (typeof notificationId !== "string" || !notificationId.trim())) {
    throw new Error("Invalid notifications payload");
  }
  if (isSupabaseAuthEnabled()) {
    const targetUserId = await getSupabaseNotificationUserId(userId);
    let query = supabase.from("notifications").update({ read_at: new Date().toISOString() })
      .eq("user_id", targetUserId).is("deleted_at", null).is("read_at", null);
    if (notificationId) query = query.eq("id", notificationId);
    const { error } = await query;
    if (error) throw error;
    return fetchLiveNotifications(targetUserId);
  }

  return (await markOwnedApiNotificationsRead(notificationId, userId)).map(toAppNotification);
}

export async function markLiveNotificationRead(notificationId: string, userId: string) {
  if (!notificationId) throw new Error("Invalid notifications payload");
  if (!isSupabaseAuthEnabled()) {
    await markOwnedApiNotificationsRead(notificationId, userId);
    return;
  }
  const targetUserId = await getSupabaseNotificationUserId(userId);
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", notificationId)
    .eq("user_id", targetUserId)
    .is("deleted_at", null)
    .is("read_at", null);
  if (error) throw error;
  await getSupabaseNotificationUserId(targetUserId);
}

export async function canOpenLiveNotification(notificationId: string, recipientId?: string) {
  if (!recipientId) return false;
  return Boolean(await fetchLiveNotificationDestination(notificationId, recipientId));
}

export async function fetchLiveNotificationDestination(notificationId: string, recipientId: string) {
  if (!notificationId || !recipientId) return null;
  let notification: LiveNotification | undefined;
  if (!isSupabaseAuthEnabled()) {
    // The existing API only exposes a bounded visible list. Never trust an old push
    // destination when its row cannot be found in that list.
    const rows = await fetchOwnedApiNotifications(recipientId, 100);
    notification = rows.find((item) => item.id === notificationId);
  } else {
    const targetUserId = await getSupabaseNotificationUserId(recipientId);
    const { data, error } = await supabase
      .from("notifications")
      .select("id,user_id,type,title,body,data,read_at,created_at")
      .eq("id", notificationId)
      .eq("user_id", targetUserId)
      .is("deleted_at", null)
      .limit(1);
    if (error) throw error;
    await getSupabaseNotificationUserId(targetUserId);
    if (Array.isArray(data) && data.length === 1 && data[0].user_id === targetUserId && data[0].id === notificationId) {
      notification = toLiveNotification(data[0] as NotificationRow);
    }
  }
  if (!notification) return null;
  return { type: notification.type, entityType: notification.entityType, entityId: notification.entityId,
    actorId: notification.actorId, conversationId: notification.conversationId };
}
