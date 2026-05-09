import { apiClient } from "@/lib/api/client";
import { ModerationItem } from "@/mocks/moderation";
import { UserProfile } from "@/mocks/users";
import { Event } from "@/mocks/events";

interface AdminUserResponse {
  user: UserProfile;
}

interface AdminModerationResponse {
  item: ModerationItem;
}

interface AdminEventResponse {
  event: Event;
}

export async function updateLiveUserStatus(userId: string, action: "verify" | "role" | "suspend"): Promise<UserProfile> {
  const payload = await apiClient.patch<AdminUserResponse>(`/api/admin/users/${userId}`, { action });
  if (!payload.user?.id) {
    throw new Error("Invalid admin user payload");
  }

  return payload.user;
}

export async function updateLiveModerationItem(itemId: string, action: "resolve" | "dismiss"): Promise<ModerationItem> {
  const payload = await apiClient.patch<AdminModerationResponse>(`/api/admin/moderation/${itemId}`, { action });
  if (!payload.item?.id) {
    throw new Error("Invalid admin moderation payload");
  }

  return payload.item;
}

export async function updateLiveEventPublishState(eventId: string, action: "publish" | "hide"): Promise<Event> {
  const payload = await apiClient.patch<AdminEventResponse>(`/api/admin/events/${eventId}`, { action });
  if (!payload.event?.id) {
    throw new Error("Invalid admin event payload");
  }

  return payload.event;
}
