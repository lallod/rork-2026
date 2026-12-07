import type { LiveMembership, MembershipPlan } from "@/lib/api/membership";

export type DailyDatingLimitMax = number | null;

export type DailyDatingLimits = {
  likes: DailyDatingLimitMax;
  superlikes: DailyDatingLimitMax;
};

export const DAILY_DATING_LIMITS_BY_PLAN: Record<MembershipPlan, DailyDatingLimits> = {
  free: { likes: 10, superlikes: 3 },
  premium: { likes: null, superlikes: 3 },
  gold: { likes: null, superlikes: 5 },
};

type MembershipAccess = Pick<LiveMembership, "plan" | "status"> & Partial<Pick<LiveMembership, "renewsAt">>;

export function hasActivePaidMembership(membership?: MembershipAccess | null) {
  if (!membership?.plan || membership.plan === "free") return false;
  if (membership.renewsAt !== undefined && !(Date.parse(membership.renewsAt) > Date.now())) return false;
  if (membership.status === "active" || membership.status === "restored") return true;
  return membership.status === "cancelled"
    && Boolean(membership.renewsAt)
    && new Date(membership.renewsAt as string).getTime() > Date.now();
}

export function getActiveDatingPlan(membership?: MembershipAccess | null, hasLegacyPremium = false): MembershipPlan {
  if (membership) {
    return hasActivePaidMembership(membership) ? membership.plan : "free";
  }

  return hasLegacyPremium ? "premium" : "free";
}

export function getDailyDatingLimits(membership?: MembershipAccess | null, hasLegacyPremium = false): DailyDatingLimits {
  return DAILY_DATING_LIMITS_BY_PLAN[getActiveDatingPlan(membership, hasLegacyPremium)] ?? DAILY_DATING_LIMITS_BY_PLAN.free;
}

export function hasReachedDailyDatingLimit(used: number, max: DailyDatingLimitMax) {
  return max !== null && used >= max;
}

export function formatDailyDatingLimitLabel(used: number, max: DailyDatingLimitMax, label: string) {
  if (max === null) {
    return `Unlimited ${label}`;
  }

  const remaining = Math.max(max - used, 0);
  return `${remaining} ${label} left`;
}
