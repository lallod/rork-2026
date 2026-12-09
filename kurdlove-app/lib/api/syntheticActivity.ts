import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import type { PublicationAccount } from "./publicationAccount";

export const SYNTHETIC_ACTIVITY_PREFIX = "ai:";
export const SYNTHETIC_ACTIVITY_DISCLOSURE = "AI-generated test activity. This content was not created by a real person.";

export interface SyntheticActivityActor {
  id: string;
  name: string;
  avatar: string;
  gender?: string;
  city?: string;
  country?: string;
  isSynthetic: true;
  syntheticDisclosure: string;
}

export interface SyntheticActivityRecord {
  id: string;
  parentId?: string | null;
  activityType: string;
  occurredAt: string;
  isSynthetic: true;
  syntheticDisclosure: string;
  actor: SyntheticActivityActor;
  [key: string]: unknown;
}

export function isSyntheticActivityId(value?: string | null) {
  return Boolean(value?.startsWith(SYNTHETIC_ACTIVITY_PREFIX));
}

export function rawSyntheticActivityId(value?: string | null) {
  return isSyntheticActivityId(value) ? value!.slice(SYNTHETIC_ACTIVITY_PREFIX.length) : value ?? null;
}

export function syntheticActivityReadOnlyError() {
  return new Error("This is disclosed AI test content and is view-only.");
}

export async function fetchSyntheticActivities<T extends SyntheticActivityRecord>(
  activityType: string,
  options: { parentId?: string; activityId?: string; limit?: number } = {},
  account?: PublicationAccount,
): Promise<T[]> {
  account?.assertCurrent();
  if (!isSupabaseAuthEnabled()) return [];
  const { data, error } = await (account?.client ?? supabase).rpc("beta_synthetic_public_activities", {
    activity_type_value: activityType,
    parent_activity_id_value: rawSyntheticActivityId(options.parentId),
    activity_id_value: rawSyntheticActivityId(options.activityId),
    result_limit: Math.min(Math.max(options.limit ?? 100, 1), 500),
  });
  account?.assertCurrent();
  if (error) throw error;
  if (account && !Array.isArray(data)) throw new Error("Invalid live events payload");
  if (account) {
    const activities = data.map((row: { activity?: T } | T) => row && typeof row === "object" && "activity" in row ? row.activity : row);
    if (activities.length > Math.min(Math.max(options.limit ?? 100, 1), 500)
      || activities.some((activity: T | undefined) => !activity || typeof activity.id !== "string"
        || activity.isSynthetic !== true || activity.activityType !== activityType)) throw new Error("Invalid live events payload");
    return activities as T[];
  }
  return (data ?? [])
    .map((row: { activity?: T } | T) => ("activity" in row ? row.activity : row))
    .filter((activity: T | undefined): activity is T => Boolean(activity?.id && activity.isSynthetic));
}
