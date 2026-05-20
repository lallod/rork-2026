import AsyncStorage from "@react-native-async-storage/async-storage";
import { mockNotifications, type AppNotification } from "@/mocks/notifications";

const LOCAL_NOTIFICATIONS_STORAGE_KEY = "kurdlove_local_notifications";

function isLocalNotification(value: unknown): value is AppNotification {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<AppNotification>;
  return Boolean(item.id && item.type && item.userId && item.userName && item.userAvatar && item.message && item.timeAgo && typeof item.read === "boolean");
}

export async function fetchLocalNotifications(): Promise<AppNotification[]> {
  const rawValue = await AsyncStorage.getItem(LOCAL_NOTIFICATIONS_STORAGE_KEY);
  if (!rawValue) {
    return mockNotifications;
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed) && parsed.every(isLocalNotification)) {
      return parsed;
    }
  } catch {
    return mockNotifications;
  }

  return mockNotifications;
}

export async function saveLocalNotifications(notifications: AppNotification[]) {
  await AsyncStorage.setItem(LOCAL_NOTIFICATIONS_STORAGE_KEY, JSON.stringify(notifications));
}

export async function markLocalNotificationsRead(notifications: AppNotification[], notificationId?: string) {
  const nextNotifications = notifications.map((notification) => (
    !notificationId || notification.id === notificationId
      ? { ...notification, read: true }
      : notification
  ));
  await saveLocalNotifications(nextNotifications);
  return nextNotifications;
}
