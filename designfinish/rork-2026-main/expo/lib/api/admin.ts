import { apiClient, withApiQuery } from "@/lib/api/client";
import { ModerationItem } from "@/mocks/moderation";
import { UserProfile } from "@/mocks/users";
import { Event } from "@/mocks/events";
import { ServiceProvider } from "@/mocks/services";

interface AdminUserResponse {
  user: UserProfile;
}

interface AdminModerationResponse {
  item: ModerationItem;
}

interface AdminEventResponse {
  event: Event;
}

interface AdminServiceResponse {
  provider: ServiceProvider;
}

interface ReportItem {
  id: string;
  reporterId: string;
  entityType: "post" | "question" | "service" | "event" | "profile";
  entityId: string;
  reason: string;
  status: "open" | "reviewing" | "resolved" | "dismissed";
  createdAt?: string;
}

interface ReportsResponse {
  data: ReportItem[];
}

function mapReportToModerationItem(report: ReportItem): ModerationItem {
  return {
    id: report.id,
    category: report.entityType,
    title: report.reason,
    reason: report.reason,
    reportedBy: report.reporterId,
    reportedAt: report.createdAt ? formatReportedAt(report.createdAt) : "Just now",
    severity: "medium",
    status: report.status === "reviewing" ? "in_review" : report.status,
    target: report.entityId,
  };
}

function formatReportedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Just now";
  const minutes = Math.max(1, Math.round((Date.now() - date.getTime()) / 60_000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

const LIVE_MODERATION_ITEMS_LIMIT = 50;

export async function fetchLiveModerationItems(): Promise<ModerationItem[]> {
  const payload = await apiClient.get<ReportsResponse>(withApiQuery("/api/reports", { limit: LIVE_MODERATION_ITEMS_LIMIT }));
  if (!Array.isArray(payload.data)) {
    throw new Error("Invalid reports payload");
  }

  return payload.data.map(mapReportToModerationItem);
}

export async function updateLiveUserStatus(userId: string, action: "verify" | "role" | "suspend"): Promise<UserProfile> {
  const payload = await apiClient.patch<AdminUserResponse>(`/api/admin/users/${encodeURIComponent(userId)}`, { action });
  if (!payload.user?.id) {
    throw new Error("Invalid admin user payload");
  }

  return payload.user;
}

export async function updateLiveModerationItem(itemId: string, action: "resolve" | "dismiss"): Promise<ModerationItem> {
  const payload = await apiClient.patch<AdminModerationResponse>(`/api/admin/moderation/${encodeURIComponent(itemId)}`, { action });
  if (!payload.item?.id) {
    throw new Error("Invalid admin moderation payload");
  }

  return payload.item;
}

export async function updateLiveEventPublishState(eventId: string, action: "publish" | "hide"): Promise<Event> {
  const payload = await apiClient.patch<AdminEventResponse>(`/api/admin/events/${encodeURIComponent(eventId)}`, { action });
  if (!payload.event?.id) {
    throw new Error("Invalid admin event payload");
  }

  return payload.event;
}

export async function updateLiveServiceAdminState(providerId: string, action: "feature" | "review"): Promise<ServiceProvider> {
  const payload = await apiClient.patch<AdminServiceResponse>(`/api/admin/services/${encodeURIComponent(providerId)}`, { action });
  if (!payload.provider?.id) {
    throw new Error("Invalid admin service payload");
  }

  return payload.provider;
}
