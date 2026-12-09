import { withPublicationAccount } from "@/lib/api/publicationAccount";

export type AiServiceMemberReviewSource = Readonly<{
  kind: "ai-service-member-review"; field: "body"; id: string; parentId: string;
  ownerId: string; providerOwnerId: string; memberId: string; original: string;
}>;
const uuid = (value: unknown) => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : null;
const columns = ["id", "body", "author_id", "service_activity_id", "created_at", "parent_actor_id", "parent_occurred_at", "parent_disclosure"];

export function aiServiceMemberReviewReference(id: string, parentId: string, memberId: string) {
  const parent = parentId.startsWith("ai:") ? parentId.slice(3) : "";
  return uuid(id) && uuid(parent) && uuid(memberId) ? { id, parentId: parent } : null;
}

/** Narrow consent-gated RPC; no direct table access, client text or client parent is sent. */
export async function readAiServiceMemberReviewSource(id: string, parentId: string, memberId: string,
  signal: AbortSignal, isCurrent: () => boolean): Promise<AiServiceMemberReviewSource | null> {
  const reference = aiServiceMemberReviewReference(id, parentId, memberId);
  if (!reference || signal.aborted || !isCurrent()) return null;
  return withPublicationAccount(memberId, async account => {
    const assertCurrent = () => {
      account.assertCurrent();
      if (signal.aborted || !isCurrent()) throw new Error("TRANSLATION_UNAVAILABLE");
    };
    assertCurrent();
    const result = await account.client.rpc("member_translation_ai_service_review", { review_id_value: id }).abortSignal(signal);
    assertCurrent();
    const row = !result.error && Array.isArray(result.data) && result.data.length === 1 ? record(result.data[0]) : null;
    if (!row || Object.keys(row).some(key => !columns.includes(key)) || row.id !== id || row.service_activity_id !== reference.parentId
      || !uuid(row.author_id) || !uuid(row.parent_actor_id)
      || typeof row.created_at !== "string" || !Number.isFinite(Date.parse(row.created_at))
      || typeof row.parent_occurred_at !== "string" || !Number.isFinite(Date.parse(row.parent_occurred_at))
      || typeof row.parent_disclosure !== "string" || !row.parent_disclosure.trim()
      || typeof row.body !== "string" || !row.body.trim() || row.body.length > 2000
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(row.body)) return null;
    return Object.freeze({ ...reference, kind: "ai-service-member-review", field: "body",
      ownerId: row.author_id as string, providerOwnerId: row.parent_actor_id as string, memberId, original: row.body });
  });
}

export function matchesAiServiceMemberReview(source: AiServiceMemberReviewSource | null | undefined,
  id: string, parentId: string, ownerId: string, memberId: string, original: string, providerOwnerId: string) {
  const reference = aiServiceMemberReviewReference(id, parentId, memberId);
  return Boolean(source && reference && source.kind === "ai-service-member-review" && source.field === "body"
    && source.id === id && source.parentId === reference.parentId && source.ownerId === ownerId
    && source.memberId === memberId && source.original === original && source.providerOwnerId === providerOwnerId);
}
