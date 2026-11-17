import { withPublicationAccount } from "@/lib/api/publicationAccount";

export const syntheticServiceFields = Object.freeze(["bio", ...Array.from({ length: 100 }, (_, index) =>
  [`offering_${index}_name`, `offering_${index}_duration`]).flat()]);
export type SyntheticServiceKind = "synthetic-service" | "synthetic-service-review";
export type SyntheticServiceSource = Readonly<{
  kind: SyntheticServiceKind; id: string; routeId: string; field: string; original: string;
  preview: string; ownerId: string; providerId: string; providerOwnerId: string; memberId: string;
}>;
const uuid = (value: unknown): value is string => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : null;

export function syntheticServiceReference(kind: string, routeId: string, field: string, memberId: string) {
  return routeId.startsWith("ai:") && uuid(routeId.slice(3)) && uuid(memberId)
    && (kind === "synthetic-service" ? syntheticServiceFields.includes(field) : kind === "synthetic-service-review" && field === "body")
    ? routeId.slice(3) : null;
}

function validActivity(value: unknown, routeId: string, type: string) {
  const item = record(value), actor = record(item?.actor);
  return item?.id === routeId && item.activityType === type && item.isSynthetic === true
    && actor?.isSynthetic === true && uuid(actor.id) && typeof item.syntheticDisclosure === "string" && item.syntheticDisclosure.trim()
    && typeof item.occurredAt === "string" && Number.isFinite(Date.parse(item.occurredAt)) ? item : null;
}

export async function readSyntheticServiceTranslationSource(kind: SyntheticServiceKind, routeId: string, field: string,
  memberId: string, signal: AbortSignal, isCurrent: () => boolean): Promise<SyntheticServiceSource | null> {
  const id = syntheticServiceReference(kind, routeId, field, memberId);
  if (!id || signal.aborted || !isCurrent()) return null;
  return withPublicationAccount(memberId, async account => {
    const assertCurrent = () => {
      account.assertCurrent();
      if (signal.aborted || !isCurrent()) throw new Error("TRANSLATION_UNAVAILABLE");
    };
    const read = async (name: string, args: Record<string, unknown>) => {
      assertCurrent();
      const result = await account.client.rpc(name, args).abortSignal(signal);
      assertCurrent();
      return result.error ? null : result.data;
    };
    const activity = async (activityId: string, type: string) => {
      const rows = await read("beta_synthetic_public_activities", { activity_type_value: type, activity_id_value: activityId,
        parent_activity_id_value: null, result_limit: 1 });
      return Array.isArray(rows) && rows.length === 1 ? validActivity(record(rows[0])?.activity, `ai:${activityId}`, type) : null;
    };
    const review = kind === "synthetic-service-review", item = await activity(id, review ? "service_review" : "service");
    if (!item) return null;
    const parentId = review && typeof item.parentId === "string" && item.parentId.startsWith("ai:") ? item.parentId.slice(3) : id;
    if (review ? !uuid(parentId) || parentId === id || item.parentId !== `ai:${parentId}` : item.parentId !== null) return null;
    const parent = review ? await activity(parentId, "service") : item;
    if (!parent || parent.parentId !== null) return null;
    const ids = review ? [id, parentId] : [id];
    const engagement = await read("beta_synthetic_activity_engagement", { activity_ids: ids });
    if (!Array.isArray(engagement) || engagement.length !== ids.length
      || ids.some(value => engagement.filter(row => record(row)?.activity_id === value && record(row)?.hidden === false).length !== 1)) return null;
    const offering = /^offering_(\d{1,2})_(name|duration)$/.exec(field);
    const text = offering ? record(Array.isArray(item.servicesOffered) ? item.servicesOffered[Number(offering[1])] : null)?.[offering[2]] : item[field];
    if (typeof text !== "string" || !text.trim() || text.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return null;
    return Object.freeze({ kind, id, routeId, field, original: text, preview: review ? `AI test \u00b7 ${text}` : text,
      ownerId: record(item.actor)!.id as string, providerId: `ai:${parentId}`, providerOwnerId: record(parent.actor)!.id as string, memberId });
  });
}

export function matchesSyntheticService(source: SyntheticServiceSource | null | undefined, kind: SyntheticServiceKind,
  id: string, field: string, memberId: string, original: string, ownerId: string, providerId: string, providerOwnerId: string) {
  return Boolean(source && syntheticServiceReference(kind, id, field, memberId) === source.id && source.routeId === id
    && source.kind === kind && source.field === field && source.memberId === memberId && source.ownerId === ownerId
    && source.providerId === providerId && source.providerOwnerId === providerOwnerId && source.preview === original
    && source.preview === (kind === "synthetic-service-review" ? `AI test \u00b7 ${source.original}` : source.original));
}
