import { withPublicationAccount } from "@/lib/api/publicationAccount";

export type QuestionTextKind = "question" | "answer" | "synthetic-question" | "synthetic-answer" | "ai-question-member-answer";
export type QuestionTextPreview = "display" | "saved-title" | "saved-body";
export type QuestionTextSource = Readonly<{
  kind: QuestionTextKind; id: string; routeId: string; field: "title" | "body"; original: string;
  memberId: string; questionId: string; ownerId: string | null; questionOwnerId: string | null; isAnonymous: boolean;
}>;
const uuid = (value: unknown): value is string => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : null;
const date = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
const text = (value: unknown): value is string => typeof value === "string" && !!value.trim() && value.length <= 2000
  && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);

export function questionTextReference(kind: string, routeId: string, field: string, questionId: string, memberId: string) {
  if (!uuid(memberId)) return null;
  const synthetic = kind === "synthetic-question" || kind === "synthetic-answer";
  const id = synthetic && routeId.startsWith("ai:") ? routeId.slice(3) : routeId;
  const parent = synthetic || kind === "ai-question-member-answer"
    ? questionId.startsWith("ai:") ? questionId.slice(3) : "" : questionId;
  const root = kind === "question" || kind === "synthetic-question";
  return uuid(id) && uuid(parent) && (root ? id === parent && ["title", "body"].includes(field)
    : ["answer", "synthetic-answer", "ai-question-member-answer"].includes(kind) && id !== parent && field === "body")
    && (!synthetic || routeId === `ai:${id}`) ? id : null;
}

function activity(value: unknown, id: string, type: string) {
  const item = record(value), actor = record(item?.actor);
  return item?.id === `ai:${id}` && item.activityType === type && item.isSynthetic === true
    && actor?.isSynthetic === true && uuid(actor.id) && date(item.occurredAt)
    && typeof item.syntheticDisclosure === "string" && item.syntheticDisclosure.trim() ? item : null;
}

/** Narrow, consent-gated ordinary sources never return an anonymous question's author. */
export async function readQuestionTextSource(kind: QuestionTextKind, routeId: string, field: "title" | "body",
  questionId: string, memberId: string, signal: AbortSignal, isCurrent: () => boolean): Promise<QuestionTextSource | null> {
  const id = questionTextReference(kind, routeId, field, questionId, memberId);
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
    const base = { kind, id, routeId, field, questionId, memberId };
    if (kind === "question" || kind === "answer") {
      const root = kind === "question";
      const rows = await read(root ? "member_translation_question" : "member_translation_answer",
        { [root ? "question_id_value" : "answer_id_value"]: id });
      const item = Array.isArray(rows) && rows.length === 1 ? record(rows[0]) : null;
      const allowed = root ? ["id", "title", "body", "author_id", "is_anonymous", "created_at"]
        : ["id", "body", "author_id", "question_id", "created_at", "parent_author_id", "parent_is_anonymous", "parent_created_at"];
      if (!item || item.id !== id || Object.keys(item).some(key => !allowed.includes(key)) || !date(item.created_at) || !text(item[field])) return null;
      const anonymous = root ? item.is_anonymous : item.parent_is_anonymous;
      const ownerId = item.author_id, parentOwner = root ? ownerId : item.parent_author_id;
      if (typeof anonymous !== "boolean" || (anonymous ? parentOwner !== null : !uuid(parentOwner))
        || (root ? !anonymous && !uuid(ownerId) : !uuid(ownerId) || item.question_id !== questionId || !date(item.parent_created_at))) return null;
      return Object.freeze({ ...base, original: item[field] as string, ownerId: ownerId as string | null,
        questionOwnerId: parentOwner as string | null, isAnonymous: anonymous });
    }
    if (kind === "ai-question-member-answer") {
      const rows = await read("member_translation_ai_question_answer", { answer_id_value: id });
      const item = Array.isArray(rows) && rows.length === 1 ? record(rows[0]) : null;
      const allowed = ["id", "body", "author_id", "question_activity_id", "created_at", "parent_actor_id", "parent_occurred_at", "parent_disclosure"];
      if (!item || item.id !== id || Object.keys(item).some(key => !allowed.includes(key)) || !text(item.body)
        || !uuid(item.author_id) || !uuid(item.question_activity_id) || `ai:${item.question_activity_id}` !== questionId
        || !uuid(item.parent_actor_id) || !date(item.created_at) || !date(item.parent_occurred_at)
        || typeof item.parent_disclosure !== "string" || !item.parent_disclosure.trim()) return null;
      return Object.freeze({ ...base, original: item.body, ownerId: item.author_id, questionOwnerId: item.parent_actor_id, isAnonymous: false });
    }
    const readActivity = async (rawId: string, type: string) => {
      const rows = await read("beta_synthetic_public_activities", { activity_type_value: type, activity_id_value: rawId,
        parent_activity_id_value: null, result_limit: 1 });
      return Array.isArray(rows) && rows.length === 1 ? activity(record(rows[0])?.activity, rawId, type) : null;
    };
    const root = kind === "synthetic-question", item = await readActivity(id, root ? "question" : "answer");
    if (!item || (root ? item.parentId !== null : item.parentId !== questionId)) return null;
    const parentId = questionId.slice(3), parent = root ? item : await readActivity(parentId, "question");
    if (!parent || parent.parentId !== null || !text(item[field])) return null;
    const ids = root ? [id] : [id, parentId];
    const engagement = await read("beta_synthetic_activity_engagement", { activity_ids: ids });
    if (!Array.isArray(engagement) || engagement.length !== ids.length
      || ids.some(id => engagement.filter(value => record(value)?.activity_id === id && record(value)?.hidden === false).length !== 1)) return null;
    return Object.freeze({ ...base, original: item[field] as string, ownerId: record(item.actor)!.id as string,
      questionOwnerId: record(parent.actor)!.id as string, isAnonymous: false });
  });
}

export function questionTextPreview(source: QuestionTextSource, mode: QuestionTextPreview) {
  if (mode === "saved-title") return source.field === "title" && ["question", "synthetic-question"].includes(source.kind)
    ? source.kind === "synthetic-question" ? Array.from(source.original).slice(0, 180).join("") : source.original : null;
  if (mode === "saved-body") return source.kind === "question" && source.field === "body" ? source.original.slice(0, 80) : null;
  if (mode !== "display") return null;
  return source.kind === "synthetic-answer" || source.kind === "synthetic-question" && source.field === "title"
    ? `AI test \u00b7 ${source.original}` : source.original;
}

export function matchesQuestionText(source: QuestionTextSource | null | undefined, kind: QuestionTextKind,
  id: string, field: string, questionId: string, memberId: string, original: string, mode: QuestionTextPreview,
  ownerId?: string | null, questionOwnerId?: string | null, isAnonymous?: boolean) {
  return Boolean(source && questionTextReference(kind, id, field, questionId, memberId) === source.id
    && source.kind === kind && source.routeId === id && source.field === field && source.questionId === questionId
    && source.memberId === memberId && questionTextPreview(source, mode) === original
    && (ownerId === undefined || source.ownerId === ownerId) && (questionOwnerId === undefined || source.questionOwnerId === questionOwnerId)
    && (isAnonymous === undefined || source.isAnonymous === isAnonymous));
}
