import type { LiveMembership, MembershipPlan } from "@/lib/api/membership";
import { createPrivateLocalStore, isPrivateLocalId } from "@/lib/storage/privateLocalRecord";

const LOCAL_MEMBERSHIP_STORAGE_KEY = "kurdlove_local_memberships";
type StoredMembership = Partial<LiveMembership> & Pick<LiveMembership, "id" | "userId">;
type StoredMemberships = StoredMembership | StoredMembership[];

function buildDefaultLocalMembership(userId: string): LiveMembership {
  const timestamp = new Date().toISOString();
  return { id: `local-membership-${userId}`, userId, plan: "free", status: "inactive", createdAt: timestamp, updatedAt: timestamp };
}

function isMembership(value: unknown): value is StoredMembership {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Partial<LiveMembership>;
  return isPrivateLocalId(item.id) && isPrivateLocalId(item.userId)
    && (item.plan === undefined || ["free", "premium", "gold"].includes(item.plan))
    && (item.status === undefined || ["inactive", "active", "restored", "cancelled"].includes(item.status))
    && [item.renewsAt, item.createdAt, item.updatedAt].every(date => date === undefined || typeof date === "string");
}

function assertMemberships(value: unknown): asserts value is StoredMemberships {
  const items = Array.isArray(value) ? value : [value];
  if (!items.every(isMembership) || new Set(items.map(item => item.userId)).size !== items.length
    || new Set(items.map(item => item.id)).size !== items.length) throw new Error("LOCAL_MEMBERSHIPS_INVALID");
}

const store = createPrivateLocalStore<StoredMemberships>(LOCAL_MEMBERSHIP_STORAGE_KEY, assertMemberships, () => []);
const rows = (stored: StoredMemberships) => Array.isArray(stored) ? stored : [stored];

function forDisplay(item: StoredMembership | undefined, userId: string): LiveMembership {
  const defaults = buildDefaultLocalMembership(userId);
  return { ...defaults, ...item, plan: item?.plan ?? defaults.plan, status: item?.status ?? defaults.status,
    createdAt: item?.createdAt ?? defaults.createdAt, updatedAt: item?.updatedAt ?? defaults.updatedAt };
}

export async function fetchLocalMembership(userId: string): Promise<LiveMembership> {
  if (!isPrivateLocalId(userId)) throw new Error("LOCAL_MEMBERSHIP_OWNER_REQUIRED");
  return store.run(stored => forDisplay(rows(stored).find(item => item.userId === userId), userId));
}

// These records only support local previews; live entitlements still come from the membership API.
async function changeMembership(userId: string, change: (current: LiveMembership) => LiveMembership) {
  if (!isPrivateLocalId(userId)) throw new Error("LOCAL_MEMBERSHIP_OWNER_REQUIRED");
  return store.run(async (stored, save) => {
    const items = rows(stored);
    const current = forDisplay(items.find(item => item.userId === userId), userId);
    const next = change(current);
    if (next !== current) await save([next, ...items.filter(item => item.userId !== userId)]);
    return next;
  });
}

export async function activateLocalMembership(plan: Exclude<MembershipPlan, "free">, userId: string, status: "active" | "restored" = "active") {
  if (!["premium", "gold"].includes(plan) || !["active", "restored"].includes(status)) throw new Error("LOCAL_MEMBERSHIP_ACTIVATION_INVALID");
  return changeMembership(userId, current => current.plan === plan && current.status === status ? current : {
    ...current, plan, status, renewsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(), updatedAt: new Date().toISOString(),
  });
}

export async function cancelLocalMembership(userId: string) {
  return changeMembership(userId, current => current.status === "cancelled" && current.renewsAt === undefined ? current : {
    ...current, status: "cancelled", renewsAt: undefined, updatedAt: new Date().toISOString(),
  });
}

export async function resetLocalMembership(userId: string) {
  return changeMembership(userId, current => current.plan === "free" && current.status === "inactive" && current.renewsAt === undefined ? current : {
    ...current, plan: "free", status: "inactive", renewsAt: undefined, updatedAt: new Date().toISOString(),
  });
}
