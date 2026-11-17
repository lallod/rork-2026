import { withPublicationAccount } from "@/lib/api/publicationAccount";

export type StoryTranslationSource = Readonly<{
  kind: "story" | "synthetic-story";
  id: string;
  routeId: string;
  field: "caption";
  original: string;
  ownerId: string;
  memberId: string;
  expiresAt: number | null;
}>;

const uuid = (value: unknown) => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : null;

export function storyTranslationReference(routeId: string, memberId: string) {
  if (!uuid(memberId)) return null;
  if (uuid(routeId)) return { kind: "story" as const, id: routeId };
  if (routeId.startsWith("ai:") && uuid(routeId.slice(3))) return { kind: "synthetic-story" as const, id: routeId.slice(3) };
  return null;
}

/** Route captions and cached cards cannot authorize a translation. Re-read the exact member-visible source. */
export async function readStoryTranslationSource(routeId: string, memberId: string, signal: AbortSignal,
  isCurrent: () => boolean): Promise<StoryTranslationSource | null> {
  const reference = storyTranslationReference(routeId, memberId);
  if (!reference || signal.aborted || !isCurrent()) return null;
  return withPublicationAccount(memberId, async account => {
    const assertCurrent = () => {
      account.assertCurrent();
      if (signal.aborted || !isCurrent()) throw new Error("TRANSLATION_UNAVAILABLE");
    };
    assertCurrent();
    let text: unknown, ownerId: unknown, expiresAt: number | null = null;
    if (reference.kind === "synthetic-story") {
      const { data, error } = await account.client.rpc("beta_synthetic_public_activities", {
        activity_type_value: "story", activity_id_value: reference.id, parent_activity_id_value: null, result_limit: 1,
      }).abortSignal(signal);
      assertCurrent();
      if (error || !Array.isArray(data) || data.length !== 1) return null;
      const activity = record(record(data[0])?.activity), actor = record(activity?.actor);
      if (!activity || activity.id !== routeId || activity.activityType !== "story" || activity.isSynthetic !== true
        || activity.parentId !== null || actor?.isSynthetic !== true
        || typeof activity.syntheticDisclosure !== "string" || !activity.syntheticDisclosure.trim()
        || typeof activity.occurredAt !== "string" || !Number.isFinite(Date.parse(activity.occurredAt))) return null;
      text = activity.caption; ownerId = actor.id;
    } else {
      const { data, error } = await account.client.from("stories")
        .select("id,caption,author_id,status,deleted_at,expires_at").eq("id", reference.id).eq("status", "approved")
        .is("deleted_at", null).gt("expires_at", new Date().toISOString()).limit(2).abortSignal(signal);
      assertCurrent();
      if (error || !Array.isArray(data) || data.length !== 1) return null;
      const row = record(data[0]);
      if (!row || row.id !== reference.id || row.status !== "approved" || row.deleted_at !== null
        || typeof row.expires_at !== "string" || typeof row.author_id !== "string" || !uuid(row.author_id)) return null;
      expiresAt = Date.parse(row.expires_at);
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
      text = row.caption; ownerId = row.author_id;
      for (const [name, args] of [
        ["is_real_active_profile", { profile_user_id: ownerId }],
        ["can_view_public_profile", { target_user_id: ownerId }],
      ] as const) {
        const result = await account.client.rpc(name, args).abortSignal(signal);
        assertCurrent();
        if (result.error || result.data !== true) return null;
      }
    }
    if (typeof ownerId !== "string" || !uuid(ownerId) || typeof text !== "string" || !text.trim() || text.length > 2000
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)
      || (expiresAt !== null && expiresAt <= Date.now())) return null;
    assertCurrent();
    return Object.freeze({ ...reference, routeId, memberId, field: "caption", original: text, ownerId, expiresAt });
  });
}

export function matchesStoryTranslation(source: StoryTranslationSource | null | undefined, routeId: string,
  ownerId: string, memberId: string, caption: string) {
  const reference = storyTranslationReference(routeId, memberId);
  return Boolean(source && reference && source.kind === reference.kind && source.id === reference.id
    && source.routeId === routeId && source.memberId === memberId && source.ownerId === ownerId
    && (source.expiresAt === null || source.expiresAt > Date.now())
    && (source.kind === "synthetic-story" ? `AI test \u00b7 ${source.original}` : source.original) === caption);
}
