import { apiClient } from "@/lib/api/client";

export type MembershipPlan = "free" | "premium" | "gold";
export type MembershipStatus = "inactive" | "active" | "restored" | "cancelled";

export interface LiveMembership {
  id: string;
  userId: string;
  plan: MembershipPlan;
  status: MembershipStatus;
  renewsAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface LiveMembershipResponse {
  membership: LiveMembership;
}

function validateMembership(payload: LiveMembershipResponse): LiveMembership {
  if (!payload.membership?.id) {
    throw new Error("Invalid membership payload");
  }

  return payload.membership;
}

export async function fetchLiveMembership(userId: string): Promise<LiveMembership> {
  const payload = await apiClient.get<LiveMembershipResponse>(`/api/membership?userId=${encodeURIComponent(userId)}`);
  return validateMembership(payload);
}

export async function checkoutLiveMembership(plan: Exclude<MembershipPlan, "free">, userId: string): Promise<LiveMembership> {
  const payload = await apiClient.post<LiveMembershipResponse>("/api/membership/checkout", { plan, userId });
  return validateMembership(payload);
}

export async function restoreLiveMembership(userId: string): Promise<LiveMembership> {
  const payload = await apiClient.post<LiveMembershipResponse>("/api/membership/restore", { userId });
  return validateMembership(payload);
}
