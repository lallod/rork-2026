import AsyncStorage from "@react-native-async-storage/async-storage";
import { mockNotifications, type AppNotification } from "@/mocks/notifications";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_NOTIFICATIONS_STORAGE_KEY = "kurdlove_local_notifications";

type StoredLocalNotification = AppNotification & { recipientId?: string };

function isLocalNotification(value: unknown): value is StoredLocalNotification {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<StoredLocalNotification>;
  return Boolean(
    item.id
    && item.type
    && item.userId
    && item.userName
    && item.userAvatar
    && item.message
    && item.timeAgo
    && typeof item.read === "boolean"
    && (typeof item.recipientId === "undefined" || typeof item.recipientId === "string")
  );
}

function seedNotificationsForUser(userId: string): StoredLocalNotification[] {
  return mockNotifications.map((notification) => ({ ...notification, recipientId: userId }));
}

function getNotificationDedupeKey(notification: StoredLocalNotification) {
  return `${notification.recipientId ?? ""}|${notification.id}`;
}

function dedupeStoredNotifications(notifications: StoredLocalNotification[]) {
  const seen = new Set<string>();
  return notifications.filter((notification) => {
    const key = getNotificationDedupeKey(notification);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

async function readStoredNotifications(): Promise<StoredLocalNotification[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_NOTIFICATIONS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isLocalNotification)) {
      return dedupeStoredNotifications(parsed);
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredNotifications(notifications: StoredLocalNotification[]) {
  await AsyncStorage.setItem(LOCAL_NOTIFICATIONS_STORAGE_KEY, JSON.stringify(dedupeStoredNotifications(notifications)));
}

export async function fetchLocalNotifications(userId: string): Promise<AppNotification[]> {
  const items = await readStoredNotifications();
  const storedUserNotifications = items.filter((notification) => notification.recipientId === userId);
  const userNotifications = items.filter((notification) => notification.recipientId === userId && !isLocalQaArtifactText(
    notification.id,
    notification.message,
    notification.userName,
    notification.entityId,
  ));
  if (userNotifications.length > 0) {
    const storedUserNotificationIds = new Set(storedUserNotifications.map((notification) => notification.id));
    const missingSeedNotifications = seedNotificationsForUser(userId).filter((notification) => !storedUserNotificationIds.has(notification.id));
    if (missingSeedNotifications.length > 0) {
      await saveStoredNotifications([...items, ...missingSeedNotifications]);
      return [...userNotifications, ...missingSeedNotifications].map(({ recipientId: _recipientId, ...notification }) => notification);
    }

    return userNotifications.map(({ recipientId: _recipientId, ...notification }) => notification);
  }

  const seededNotifications = seedNotificationsForUser(userId);
  await saveStoredNotifications([...items, ...seededNotifications]);
  return seededNotifications.map(({ recipientId: _recipientId, ...notification }) => notification);
}

export async function saveLocalNotifications(userId: string, notifications: AppNotification[]) {
  const items = await readStoredNotifications();
  const nextNotifications = [
    ...items.filter((notification) => notification.recipientId !== userId),
    ...notifications.map((notification) => ({ ...notification, recipientId: userId })),
  ];
  await saveStoredNotifications(nextNotifications);
}

export async function markLocalNotificationsRead(userId: string, notifications: AppNotification[], notificationId?: string) {
  const nextNotifications = notifications.map((notification) => (
    !notificationId || notification.id === notificationId
      ? { ...notification, read: true }
      : notification
  ));
  await saveLocalNotifications(userId, nextNotifications);
  return nextNotifications;
}
