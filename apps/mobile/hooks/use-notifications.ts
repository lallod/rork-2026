import { useQuery } from "@tanstack/react-query";
import { isBlockedNotification } from "@/lib/blocked-content";
import { resolveNotification } from "@/lib/entity-resolution";
import { isNotificationEnabled } from "@/lib/user-preferences";
import { fetchNotifications } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";
import type { AppNotification } from "@/types";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";

export function useNotifications() {
  const readNotificationIds = useAppStore((state) => state.readNotificationIds);
  const localNotifications = useAppStore((state) => state.localNotifications);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);
  const notificationPreferences = useAppStore((state) => state.notificationPreferences);

  const query = useQuery({
    queryKey: ["notifications"],
    queryFn: fetchNotifications
  });

  const mergedNotifications: AppNotification[] = [...(ALLOW_LOCAL_DATA_FALLBACK ? localNotifications : []), ...((query.data ?? []) as AppNotification[])];
  const seen = new Set<string>();

  return {
    ...query,
    data: mergedNotifications
      .filter((item) => {
        if (seen.has(item.id)) {
          return false;
        }
        seen.add(item.id);
        return isNotificationEnabled(item, notificationPreferences) && !isBlockedNotification(blockedUserIds, item);
      })
      .map((item) => ({
        ...item,
        read: item.read || (ALLOW_LOCAL_DATA_FALLBACK && readNotificationIds.includes(item.id))
      }))
      .map(resolveNotification)
      .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
  };
}
