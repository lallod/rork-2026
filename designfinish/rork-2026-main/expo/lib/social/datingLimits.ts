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

export function hasActivePaidMembership(membership?: Pick<LiveMembership, "plan" | "status"> | null) {
  return Boolean(membership?.plan && membership.plan !== "free" && (membership.status === "active" || membership.status === "restored"));
}

export function getActiveDatingPlan(membership?: Pick<LiveMembership, "plan" | "status"> | null, hasLegacyPremium = false): MembershipPlan {
  if (membership) {
    return hasActivePaidMembership(membership) ? membership.plan : "free";
  }

  return hasLegacyPremium ? "premium" : "free";
}

export function getDailyDatingLimits(membership?: Pick<LiveMembership, "plan" | "status"> | null, hasLegacyPremium = false): DailyDatingLimits {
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
