import { withPublicationAccount } from "@/lib/api/publicationAccount";

export type SyntheticEventField = "title" | "description";
export type SyntheticEventPreview = "display" | "shared" | "saved";
export type SyntheticEventSource = Readonly<{
  kind: "synthetic-event"; id: string; routeId: string; field: SyntheticEventField;
  original: string; preview: string; mode: SyntheticEventPreview; ownerId: string; memberId: string;
}>;
const uuid = (value: unknown) => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : null;

export function syntheticEventReference(id: string, field: string, memberId: string, mode: SyntheticEventPreview = "display") {
  return id.startsWith("ai:") && uuid(id.slice(3)) && uuid(memberId) && ["title", "description"].includes(field)
    && ["display", "shared", "saved"].includes(mode) && (mode === "display" || field === "title") ? id.slice(3) : null;
}

function previewOf(text: string, field: SyntheticEventField, mode: SyntheticEventPreview) {
  if (mode === "shared") return Array.from(`AI test: ${text}`).slice(0, 300).join("");
  if (mode === "saved") return Array.from(text).slice(0, 180).join("");
  return field === "title" ? `AI test \u00b7 ${text}` : text;
}

export async function readSyntheticEventTranslationSource(routeId: string, field: SyntheticEventField, memberId: string,
  mode: SyntheticEventPreview, signal: AbortSignal, isCurrent: () => boolean): Promise<SyntheticEventSource | null> {
  const id = syntheticEventReference(routeId, field, memberId, mode);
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
    const rows = await read("beta_synthetic_public_activities", { activity_type_value: "event", activity_id_value: id,
      parent_activity_id_value: null, result_limit: 1 });
    const item = Array.isArray(rows) && rows.length === 1 ? record(record(rows[0])?.activity) : null;
    const actor = record(item?.actor), text = item?.[field];
    if (!item || item.id !== routeId || item.activityType !== "event" || item.parentId !== null || item.isSynthetic !== true
      || actor?.isSynthetic !== true || !uuid(actor.id) || typeof item.syntheticDisclosure !== "string" || !item.syntheticDisclosure.trim()
      || typeof item.occurredAt !== "string" || !Number.isFinite(Date.parse(item.occurredAt))
      || typeof text !== "string" || !text.trim() || text.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return null;
    const engagement = await read("beta_synthetic_activity_engagement", { activity_ids: [id] });
    if (!Array.isArray(engagement) || engagement.length !== 1 || record(engagement[0])?.activity_id !== id
      || record(engagement[0])?.hidden !== false) return null;
    const preview = previewOf(text, field, mode);
    if (mode === "shared") {
      const shares = await read("beta_message_shared_entities", { entities: [{ type: "event", id }] });
      const share = Array.isArray(shares) && shares.length === 1 ? record(shares[0]) : null;
      if (!share || share.type !== "event" || share.id !== id || share.routeId !== routeId || share.isSynthetic !== true || share.title !== preview) return null;
    }
    return Object.freeze({ kind: "synthetic-event", id, routeId, field, original: text, preview, mode, ownerId: actor.id as string, memberId });
  });
}

export function matchesSyntheticEvent(source: SyntheticEventSource | null | undefined, id: string, field: SyntheticEventField,
  memberId: string, original: string, mode: SyntheticEventPreview = "display", ownerId?: string) {
  return Boolean(source && syntheticEventReference(id, field, memberId, mode) === source.id && source.routeId === id
    && source.kind === "synthetic-event" && source.field === field && source.mode === mode && source.memberId === memberId
    && (ownerId === undefined || source.ownerId === ownerId) && source.preview === original && source.preview === previewOf(source.original, field, mode));
}
