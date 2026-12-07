import { rawSyntheticActivityId } from "@/lib/api/syntheticActivity";
import { withPublicationAccount } from "@/lib/api/publicationAccount";
import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";

export type SyntheticActivityInteractionType = "like" | "save" | "hide" | "view" | "rsvp";
export type SyntheticProfileInteractionType = "follow" | "save" | "hide" | "block" | "photo_request" | "pass" | "like" | "superlike";

export interface SyntheticActivityEngagement {
  activityId: string;
  liked: boolean;
  reaction: string | null;
  likeCount: number;
  reactionCounts: Record<string, number>;
  saved: boolean;
  hidden: boolean;
  viewed: boolean;
  rsvp: boolean;
  rsvpCount: number;
}

export interface SyntheticProfileEngagement {
  profileId: string;
  followed: boolean;
  saved: boolean;
  hidden: boolean;
  blocked: boolean;
  photoAccessRequested: boolean;
  datingAction: "pass" | "like" | "superlike" | null;
  followerCount: number;
}

type ProfileEngagementRow = {
  profile_id?: string;
  followed?: boolean;
  saved?: boolean;
  hidden?: boolean;
  blocked?: boolean;
  photo_access_requested?: boolean;
  dating_action?: string | null;
  follower_count?: number | string;
};

function rawActivityIds(activityIds: string[]) {
  return Array.from(new Set(activityIds.map(rawSyntheticActivityId).filter((id): id is string => Boolean(id))));
}

function interactionRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function engagementCount(value: unknown) {
  const count = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
    throw new Error("Invalid AI test interaction response.");
  }
  return count;
}

// The last two values remain readable for reactions saved by older clients.
const ACTIVITY_REACTIONS = new Set(["like", "love", "fire", "haha", "wow", "sad", "applause", "thoughtful", "laugh", "angry"]);

export async function fetchSyntheticActivityEngagement(activityIds: string[], expectedUserId?: string) {
  if (expectedUserId !== undefined && isSupabaseAuthEnabled() && activityIds.length > 0) {
    return withPublicationAccount(expectedUserId, (account) => readSyntheticActivityEngagement(activityIds, account.client));
  }
  return readSyntheticActivityEngagement(activityIds, supabase);
}

export async function readSyntheticActivityEngagement(activityIds: string[], client: typeof supabase) {
  const rawIds = rawActivityIds(activityIds);
  const result = new Map<string, SyntheticActivityEngagement>();
  if (!isSupabaseAuthEnabled() || rawIds.length === 0) return result;

  const { data, error } = await client.rpc("beta_synthetic_activity_engagement", { activity_ids: rawIds });
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Invalid AI test interaction response.");

  for (const value of data) {
    const row = interactionRecord(value);
    if (!row || typeof row.activity_id !== "string" || !rawIds.includes(row.activity_id)
      || typeof row.liked !== "boolean" || typeof row.saved !== "boolean" || typeof row.hidden !== "boolean"
      || typeof row.viewed !== "boolean" || typeof row.rsvp !== "boolean"
      || (row.reaction !== null && (typeof row.reaction !== "string" || !ACTIVITY_REACTIONS.has(row.reaction)))) {
      throw new Error("Invalid AI test interaction response.");
    }
    const activityId = `ai:${row.activity_id}`;
    const reactionCounts = interactionRecord(row.reaction_counts);
    if (result.has(activityId) || !reactionCounts) throw new Error("Invalid AI test interaction response.");
    const counts: Record<string, number> = {};
    for (const [reaction, count] of Object.entries(reactionCounts)) {
      if (!ACTIVITY_REACTIONS.has(reaction)) throw new Error("Invalid AI test interaction response.");
      counts[reaction] = engagementCount(count);
    }
    result.set(activityId, {
      activityId,
      liked: row.liked,
      reaction: row.reaction,
      likeCount: engagementCount(row.like_count),
      reactionCounts: counts,
      saved: row.saved,
      hidden: row.hidden,
      viewed: row.viewed,
      rsvp: row.rsvp,
      rsvpCount: engagementCount(row.rsvp_count),
    });
  }
  return result;
}

export async function setSyntheticActivityInteraction(
  activityId: string,
  interactionType: SyntheticActivityInteractionType,
  enabled: boolean,
  expectedUserId: string,
  reaction?: string | null,
) {
  const rawId = rawSyntheticActivityId(activityId);
  if (!rawId) throw new Error("AI test content is not available.");
  const normalizedReaction = interactionType === "like" ? (reaction ?? "like").trim().toLowerCase() : null;
  if (normalizedReaction !== null && !ACTIVITY_REACTIONS.has(normalizedReaction)) {
    throw new Error("Unsupported reaction.");
  }
  const selectedReaction = enabled ? normalizedReaction : null;
  return withPublicationAccount(expectedUserId, async (account) => {
    const { data, error } = await account.client.rpc("set_beta_synthetic_activity_interaction", {
      activity_id_value: rawId,
      interaction_type_value: interactionType,
      enabled_value: enabled,
      reaction_value: reaction ?? null,
    });
    if (error) throw error;
    const result = interactionRecord(data);
    if (!result || result.activityId !== `ai:${rawId}` || result.interactionType !== interactionType
      || result.enabled !== enabled || typeof result.count !== "number"
      || !Number.isSafeInteger(result.count) || result.count < 0 || result.reaction !== selectedReaction) {
      throw new Error("Invalid AI test interaction response.");
    }
    return { enabled, count: result.count, reaction: selectedReaction };
  });
}

export async function fetchSyntheticUserActivityIds(interactionType: SyntheticActivityInteractionType, expectedUserId: string, activityType?: string) {
  if (!isSupabaseAuthEnabled()) return [];
  return withPublicationAccount(expectedUserId, async (account) => {
    const { data, error } = await account.client.rpc("beta_synthetic_user_activity_ids", {
      interaction_type_value: interactionType,
      activity_type_value: activityType ?? null,
    });
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Invalid AI test interaction response.");
    return data.map((value: unknown) => {
      const row = interactionRecord(value);
      if (!row || typeof row.activity_id !== "string" || !row.activity_id.startsWith("ai:") || row.activity_id.length <= 3) {
        throw new Error("Invalid AI test interaction response.");
      }
      return row.activity_id;
    });
  });
}

export async function fetchSyntheticProfileEngagement(profileIds: string[], expectedUserId?: string) {
  const ids = Array.from(new Set(profileIds.filter(Boolean)));
  const result = new Map<string, SyntheticProfileEngagement>();
  if (!isSupabaseAuthEnabled() || ids.length === 0) return result;

  const read = (client: typeof supabase) => client.rpc("beta_synthetic_profile_engagement", { profile_ids: ids });
  const { data, error } = expectedUserId !== undefined
    ? await withPublicationAccount(expectedUserId, async (account) => read(account.client))
    : await read(supabase);
  if (error) throw error;

  for (const row of (Array.isArray(data) ? data : []) as ProfileEngagementRow[]) {
    if (!row.profile_id) continue;
    const datingAction = row.dating_action === "pass" || row.dating_action === "like" || row.dating_action === "superlike"
      ? row.dating_action
      : null;
    result.set(row.profile_id, {
      profileId: row.profile_id,
      followed: Boolean(row.followed),
      saved: Boolean(row.saved),
      hidden: Boolean(row.hidden),
      blocked: Boolean(row.blocked),
      photoAccessRequested: Boolean(row.photo_access_requested),
      datingAction,
      followerCount: Number(row.follower_count ?? 0),
    });
  }
  return result;
}

export async function setSyntheticProfileInteraction(
  profileId: string,
  interactionType: SyntheticProfileInteractionType,
  enabled: boolean,
  expectedUserId: string,
) {
  return withPublicationAccount(expectedUserId, async (account) => {
    const { data, error } = await account.client.rpc("set_beta_synthetic_profile_interaction", {
      profile_id_value: profileId,
      interaction_type_value: interactionType,
      enabled_value: enabled,
    });
    if (error) throw error;
    const result = data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : null;
    if (!result || result.profileId !== profileId || result.interactionType !== interactionType
      || result.enabled !== enabled || typeof result.count !== "number"
      || !Number.isSafeInteger(result.count) || result.count < 0) {
      throw new Error("Invalid AI test profile interaction response.");
    }
    return { enabled, count: result.count };
  });
}

export async function fetchSyntheticUserProfileIds(interactionType: SyntheticProfileInteractionType) {
  if (!isSupabaseAuthEnabled()) return [];
  const { data, error } = await supabase.rpc("beta_synthetic_user_profile_ids", {
    interaction_type_value: interactionType,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data : [])
    .map((row) => typeof row === "object" && row ? String((row as { profile_id?: unknown }).profile_id ?? "") : "")
    .filter(Boolean);
}

export async function fetchSyntheticProfileFollowerIds(profileId: string) {
  if (!isSupabaseAuthEnabled() || !profileId) return [];
  const { data, error } = await supabase.rpc("beta_synthetic_profile_follower_ids", {
    profile_id_value: profileId,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data : [])
    .map((row) => typeof row === "object" && row ? String((row as { user_id?: unknown }).user_id ?? "") : "")
    .filter(Boolean);
}
