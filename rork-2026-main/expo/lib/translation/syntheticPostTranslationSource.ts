import { withPublicationAccount } from "@/lib/api/publicationAccount";

export type SyntheticPostSurface = "post" | "post_comment";
export type SyntheticPostSource = Readonly<{
  kind: "synthetic-post" | "synthetic-comment";
  field: "caption" | "body";
  id: string;
  routeId: string;
  ownerId: string;
  parentId: string | null;
  memberId: string;
  original: string;
}>;
const uuid = (value: unknown) => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : null;
const rawId = (value: unknown) => typeof value === "string" && value.startsWith("ai:") && uuid(value.slice(3)) ? value.slice(3) : null;

export function syntheticPostReference(type: SyntheticPostSurface, id: string, parentId: string | undefined, memberId: string) {
  const sourceId = rawId(id);
  if (!sourceId || !uuid(memberId)) return null;
  if (type === "post" && parentId === undefined) return { kind: "synthetic-post" as const, id: sourceId, field: "caption" as const, parentId: null };
  const parent = rawId(parentId);
  if (type === "post_comment" && parent && parent !== sourceId) return { kind: "synthetic-comment" as const, id: sourceId, field: "body" as const, parentId: parent };
  return null;
}

function visibleActivity(data: unknown, id: string, type: SyntheticPostSurface, parentId: string | null) {
  const activity = Array.isArray(data) && data.length === 1 ? record(record(data[0])?.activity) : null;
  const actor = record(activity?.actor);
  if (!activity || activity.id !== `ai:${id}` || activity.activityType !== type || activity.isSynthetic !== true
    || activity.parentId !== (parentId ? `ai:${parentId}` : null) || actor?.isSynthetic !== true || !uuid(actor.id)
    || typeof activity.syntheticDisclosure !== "string" || !activity.syntheticDisclosure.trim()
    || typeof activity.occurredAt !== "string" || !Number.isFinite(Date.parse(activity.occurredAt))) return null;
  return { activity, ownerId: actor.id as string };
}

/** Generated posts/comments only; member comments on AI posts use a different database source. */
export async function readSyntheticPostTranslationSource(type: SyntheticPostSurface, routeId: string, parentId: string | undefined,
  memberId: string, signal: AbortSignal, isCurrent: () => boolean): Promise<SyntheticPostSource | null> {
  const reference = syntheticPostReference(type, routeId, parentId, memberId);
  if (!reference || signal.aborted || !isCurrent()) return null;
  return withPublicationAccount(memberId, async account => {
    const assertCurrent = () => {
      account.assertCurrent();
      if (signal.aborted || !isCurrent()) throw new Error("TRANSLATION_UNAVAILABLE");
    };
    const read = async (id: string, activityType: SyntheticPostSurface, parent: string | null) => {
      assertCurrent();
      const result = await account.client.rpc("beta_synthetic_public_activities", {
        activity_type_value: activityType, activity_id_value: id, parent_activity_id_value: parent, result_limit: 1,
      }).abortSignal(signal);
      assertCurrent();
      return result.error ? null : visibleActivity(result.data, id, activityType, parent);
    };
    const source = await read(reference.id, type, reference.parentId);
    if (!source) return null;
    const ids = [reference.id];
    if (reference.parentId) {
      if (!await read(reference.parentId, "post", null)) return null;
      ids.push(reference.parentId);
    }
    const engagement = await account.client.rpc("beta_synthetic_activity_engagement", { activity_ids: ids }).abortSignal(signal);
    assertCurrent();
    if (engagement.error || !Array.isArray(engagement.data) || engagement.data.length !== ids.length
      || ids.some(id => engagement.data.filter((value: unknown) => record(value)?.activity_id === id && record(value)?.hidden === false).length !== 1)) return null;
    const text = source.activity[reference.field];
    if (typeof text !== "string" || !text.trim() || text.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return null;
    return Object.freeze({ ...reference, routeId, ownerId: source.ownerId, memberId, original: text });
  });
}

export function matchesSyntheticPostSource(source: SyntheticPostSource | null | undefined, type: SyntheticPostSurface,
  id: string, parentId: string | undefined, ownerId: string, memberId: string, original: string) {
  const reference = syntheticPostReference(type, id, parentId, memberId);
  return Boolean(source && reference && source.kind === reference.kind && source.field === reference.field && source.id === reference.id
    && source.parentId === reference.parentId && source.routeId === id && source.ownerId === ownerId && source.memberId === memberId
    && `AI test \u00b7 ${source.original}` === original);
}
