import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LiveMembership, MembershipPlan } from "@/lib/api/membership";

const LOCAL_MEMBERSHIP_STORAGE_KEY = "kurdlove_local_memberships";

function buildDefaultLocalMembership(userId: string): LiveMembership {
  const timestamp = new Date().toISOString();
  return {
    id: `local-membership-${userId}`,
    userId,
    plan: "free",
    status: "inactive",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function normalizeMembership(value: unknown, userId: string): LiveMembership | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const membership = value as Partial<LiveMembership>;
  if (membership.userId !== userId || typeof membership.id !== "string") {
    return null;
  }

  return {
    id: membership.id,
    userId,
    plan: membership.plan === "premium" || membership.plan === "gold" ? membership.plan : "free",
    status: membership.status === "active" || membership.status === "restored" || membership.status === "cancelled" ? membership.status : "inactive",
    renewsAt: typeof membership.renewsAt === "string" ? membership.renewsAt : undefined,
    createdAt: typeof membership.createdAt === "string" ? membership.createdAt : new Date().toISOString(),
    updatedAt: typeof membership.updatedAt === "string" ? membership.updatedAt : new Date().toISOString(),
  };
}

function normalizeStoredMembership(value: unknown): LiveMembership | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const membership = value as Partial<LiveMembership>;
  return typeof membership.userId === "string"
    ? normalizeMembership(membership, membership.userId)
    : null;
}

export async function fetchLocalMembership(userId: string): Promise<LiveMembership> {
  const rawValue = await AsyncStorage.getItem(LOCAL_MEMBERSHIP_STORAGE_KEY);
  if (!rawValue) {
    return buildDefaultLocalMembership(userId);
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    const items = Array.isArray(parsed) ? parsed : [parsed];
    const membership = items
      .map((item) => normalizeMembership(item, userId))
      .find((item): item is LiveMembership => Boolean(item));
    return membership ?? buildDefaultLocalMembership(userId);
  } catch {
    return buildDefaultLocalMembership(userId);
  }
}

async function saveLocalMembership(membership: LiveMembership) {
  const rawValue = await AsyncStorage.getItem(LOCAL_MEMBERSHIP_STORAGE_KEY);
  let existingMemberships: LiveMembership[] = [];
  if (rawValue) {
    try {
      const parsed = JSON.parse(rawValue) as unknown;
      existingMemberships = (Array.isArray(parsed) ? parsed : [parsed])
        .map((item) => normalizeStoredMembership(item))
        .filter((item): item is LiveMembership => Boolean(item));
    } catch {
      existingMemberships = [];
    }
  }

  const nextMemberships = [
    membership,
    ...existingMemberships.filter((item) => item.userId !== membership.userId),
  ];
  await AsyncStorage.setItem(LOCAL_MEMBERSHIP_STORAGE_KEY, JSON.stringify(nextMemberships));
}

export async function activateLocalMembership(plan: Exclude<MembershipPlan, "free">, userId: string, status: "active" | "restored" = "active") {
  const currentMembership = await fetchLocalMembership(userId);
  const nextMembership: LiveMembership = {
    ...currentMembership,
    id: currentMembership.id || `local-membership-${userId}`,
    userId,
    plan,
    status,
    renewsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await saveLocalMembership(nextMembership);
  return nextMembership;
}

export async function resetLocalMembership(userId: string) {
  const nextMembership = buildDefaultLocalMembership(userId);
  await saveLocalMembership(nextMembership);
  return nextMembership;
}
