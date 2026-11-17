import type { TranslationTextInput, TranslationTarget } from "./memberTranslationText";

export type MemberFieldKind = "post" | "comment" | "message" | "profile" | "event" | "service" | "service-provider" | "service-offering" | "service-review" | "story" | "synthetic-story" | "synthetic-post" | "synthetic-comment" | "ai-post-member-comment" | "synthetic-event" | "synthetic-service" | "synthetic-service-review" | "ai-service-member-review" | "question" | "answer" | "synthetic-question" | "synthetic-answer" | "ai-question-member-answer";
export type MemberFieldSource = Readonly<{
  kind: MemberFieldKind;
  id: string;
  field: string;
  original: string;
  memberId: string;
  parentId?: string;
  eligible: boolean;
}>;
const fields: Readonly<Record<MemberFieldKind, readonly string[]>> = {
  post: ["body"], comment: ["body"], message: ["body"], profile: ["bio", "about"], event: ["title", "description"],
  service: ["title", "duration_label"], "service-provider": ["bio"], "service-offering": ["name", "duration_label"], "service-review": ["body"],
  story: ["caption"], "synthetic-story": ["caption"],
  "synthetic-post": ["caption"], "synthetic-comment": ["body"], "ai-post-member-comment": ["body"],
  "synthetic-event": ["title", "description"],
  "synthetic-service": ["bio", ...Array.from({ length: 100 }, (_, index) => [`offering_${index}_name`, `offering_${index}_duration`]).flat()],
  "synthetic-service-review": ["body"],
  "ai-service-member-review": ["body"],
  question: ["title", "body"], answer: ["body"], "synthetic-question": ["title", "body"],
  "synthetic-answer": ["body"], "ai-question-member-answer": ["body"],
};
const uuid = (value: unknown): value is string => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

/** Exact stored fields only. Synthetic content has a distinct kind and a resolved source UUID. */
export function memberFieldInput(source: MemberFieldSource, target: string): TranslationTextInput | null {
  if (!source.eligible || !Object.hasOwn(fields, source.kind) || !fields[source.kind].includes(source.field)
    || !uuid(source.id) || !uuid(source.memberId) || !["en", "ckb", "nb"].includes(target)
    || (["comment", "message", "service", "service-provider", "service-offering", "service-review", "story", "synthetic-story", "synthetic-post", "synthetic-comment", "ai-post-member-comment", "synthetic-event", "synthetic-service", "synthetic-service-review", "ai-service-member-review", "question", "answer", "synthetic-question", "synthetic-answer", "ai-question-member-answer"].includes(source.kind) && !uuid(source.parentId))
    || typeof source.original !== "string" || !source.original.trim() || source.original.length > 2000
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(source.original)) return null;
  return Object.freeze({ kind: source.kind, id: source.id, field: source.field, original: source.original,
    target: target as TranslationTarget, accessKey: JSON.stringify([source.memberId, source.kind, source.id, source.parentId ?? null]) });
}
