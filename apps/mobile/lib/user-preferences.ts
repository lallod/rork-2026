import type { AppNotification, NotificationPreferences } from "@/types";

export function isNotificationEnabled(notification: AppNotification, preferences: NotificationPreferences) {
  if (notification.type === "answer" || notification.type === "question") {
    return preferences.answers;
  }

  if (notification.type === "follow") {
    return preferences.follows;
  }

  if (notification.type === "connect") {
    return preferences.connections;
  }

  if (notification.type === "like" || notification.type === "comment" || notification.type === "post") {
    return preferences.social !== false;
  }

  if (notification.type === "event") {
    return preferences.events;
  }

  if (notification.type === "service") {
    return preferences.services;
  }

  return true;
}
