import { type AppNotification } from "@/types/domain";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";
import { assertSocialId, createLocalSocialStore } from "@/lib/social/localSocialStorage";

const LOCAL_NOTIFICATIONS_STORAGE_KEY = "kurdlove_local_notifications";
const TYPES = new Set(["like", "comment", "match", "message", "follow", "mention", "superlike", "event", "service"]);
const ENTITY_TYPES = new Set(["question", "event", "service", "profile", "post"]);
type StoredLocalNotification = AppNotification & { recipientId?: string };

function validateNotifications(value: unknown): StoredLocalNotification[] {
  if (!Array.isArray(value)) throw new Error("LOCAL_NOTIFICATIONS_INVALID");
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("LOCAL_NOTIFICATIONS_INVALID");
    assertSocialId(item.id);
    assertSocialId(item.userId);
    if (item.recipientId !== undefined) assertSocialId(item.recipientId);
    if (typeof item.type !== "string" || !TYPES.has(item.type) || typeof item.read !== "boolean"
      || ["userName", "userAvatar", "message", "timeAgo"].some((key) => typeof item[key] !== "string")
      || ["entityTitle", "entityMeta"].some((key) => item[key] !== undefined && typeof item[key] !== "string")
      || (item.entityType !== undefined && (typeof item.entityType !== "string" || !ENTITY_TYPES.has(item.entityType)))
      || (item.createdAt !== undefined && (typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt))))) {
      throw new Error("LOCAL_NOTIFICATIONS_INVALID");
    }
    if (item.entityId !== undefined) assertSocialId(item.entityId);
    const identity = JSON.stringify([item.recipientId ?? null, item.id]);
    if (seen.has(identity)) throw new Error("LOCAL_NOTIFICATIONS_DUPLICATE");
    seen.add(identity);
  }
  return value;
}

const store = createLocalSocialStore(LOCAL_NOTIFICATIONS_STORAGE_KEY, validateNotifications);

function visibleNotifications(items: StoredLocalNotification[], userId: string): AppNotification[] {
  return items.filter((item) => item.recipientId === userId && !isLocalQaArtifactText(
    item.id, item.message, item.userName, item.entityId,
  )).map(({ recipientId: _recipientId, ...notification }) => notification);
}

function snapshotNotifications(userId: string, notifications: AppNotification[]): StoredLocalNotification[] {
  assertSocialId(userId);
  if (!Array.isArray(notifications)) throw new Error("LOCAL_NOTIFICATIONS_INVALID");
  const owned = notifications.map((notification: StoredLocalNotification) => {
    if (!notification || typeof notification !== "object"
      || (notification.recipientId !== undefined && notification.recipientId !== userId)) {
      throw new Error("LOCAL_NOTIFICATIONS_INVALID");
    }
    return { ...notification, recipientId: userId };
  });
  validateNotifications(owned);
  const snapshot: unknown = JSON.parse(JSON.stringify(owned, (_key, value: unknown) => {
    if (typeof value === "function" || typeof value === "symbol" || (typeof value === "number" && !Number.isFinite(value))) {
      throw new Error("LOCAL_NOTIFICATIONS_INVALID");
    }
    return value;
  }));
  return validateNotifications(snapshot);
}

export async function fetchLocalNotifications(userId: string): Promise<AppNotification[]> {
  assertSocialId(userId);
  return visibleNotifications(await store.read(), userId);
}

export async function saveLocalNotifications(userId: string, notifications: AppNotification[]) {
  const snapshot = snapshotNotifications(userId, notifications);
  return store.update((items) => {
    // Unowned historical records and other recipients are retained, never adopted.
    const next = [...items.filter((item) => item.recipientId !== userId), ...snapshot];
    return { items: JSON.stringify(next) === JSON.stringify(items) ? items : next, result: undefined };
  });
}

export async function markLocalNotificationsRead(userId: string, notifications: AppNotification[], notificationId?: string) {
  assertSocialId(userId);
  if (!Array.isArray(notifications)) throw new Error("LOCAL_NOTIFICATIONS_INVALID");
  const visibleIds = new Set(notifications.map((item) => { assertSocialId(item?.id); return item.id; }));
  if (notificationId !== undefined) assertSocialId(notificationId);
  return store.update((items) => {
    let changed = false;
    const next = items.map((item) => {
      if (item.recipientId !== userId || item.read
        || !(notificationId !== undefined ? item.id === notificationId : visibleIds.has(item.id))) return item;
      changed = true;
      return { ...item, read: true };
    });
    return { items: changed ? next : items, result: visibleNotifications(next, userId) };
  });
}
