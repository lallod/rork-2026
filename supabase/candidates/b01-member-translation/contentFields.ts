type Projection = Readonly<{ table: string; id: string; field: string; status?: string; context?: readonly string[]; syntheticType?: "story" | "post" | "post_comment" | "event" | "service" | "service_review" | "question" | "answer"; memberCommentSource?: boolean; memberReviewSource?: boolean; memberAnswerSource?: boolean; questionSource?: "question" | "answer" }>;

const fields: Readonly<Record<string, Omit<Projection, "field"> & { fields: readonly string[] }>> = Object.freeze({
  post: Object.freeze({ table: "posts", id: "id", fields: Object.freeze(["body"]), status: "approved", context: Object.freeze(["author_id"]) }),
  comment: Object.freeze({ table: "post_comments", id: "id", fields: Object.freeze(["body"]), status: "approved", context: Object.freeze(["author_id"]) }),
  message: Object.freeze({ table: "messages", id: "id", fields: Object.freeze(["body"]), context: Object.freeze(["sender_id"]) }),
  profile: Object.freeze({ table: "profiles", id: "user_id", fields: Object.freeze(["bio", "about"]), status: "active", context: Object.freeze(["display_name"]) }),
  event: Object.freeze({ table: "events", id: "id", fields: Object.freeze(["title", "description"]), status: "approved", context: Object.freeze(["organizer_id"]) }),
  service: Object.freeze({ table: "services", id: "id", fields: Object.freeze(["title", "description", "duration_label"]), status: "approved", context: Object.freeze(["provider_id"]) }),
  "service-provider": Object.freeze({ table: "service_providers", id: "id", fields: Object.freeze(["bio"]), status: "approved", context: Object.freeze(["owner_id", "display_name", "business_name"]) }),
  "service-offering": Object.freeze({ table: "service_offerings", id: "id", fields: Object.freeze(["name", "duration_label"]), status: "approved", context: Object.freeze(["provider_id", "service_id"]) }),
  "service-review": Object.freeze({ table: "service_reviews", id: "id", fields: Object.freeze(["body"]), status: "approved", context: Object.freeze(["service_id", "reviewer_id"]) }),
  story: Object.freeze({ table: "stories", id: "id", fields: Object.freeze(["caption"]), status: "approved", context: Object.freeze(["author_id", "expires_at"]) }),
  "synthetic-story": Object.freeze({ table: "rpc/beta_synthetic_public_activities", id: "id", fields: Object.freeze(["caption"]), syntheticType: "story" }),
  "synthetic-post": Object.freeze({ table: "rpc/beta_synthetic_public_activities", id: "id", fields: Object.freeze(["caption"]), syntheticType: "post" }),
  "synthetic-comment": Object.freeze({ table: "rpc/beta_synthetic_public_activities", id: "id", fields: Object.freeze(["body"]), syntheticType: "post_comment" }),
  "synthetic-event": Object.freeze({ table: "rpc/beta_synthetic_public_activities", id: "id", fields: Object.freeze(["title", "description"]), syntheticType: "event" }),
  "synthetic-service": Object.freeze({ table: "rpc/beta_synthetic_public_activities", id: "id", syntheticType: "service",
    fields: Object.freeze(["bio", ...Array.from({ length: 100 }, (_, index) => [`offering_${index}_name`, `offering_${index}_duration`]).flat()]) }),
  "synthetic-service-review": Object.freeze({ table: "rpc/beta_synthetic_public_activities", id: "id", fields: Object.freeze(["body"]), syntheticType: "service_review" }),
  "ai-post-member-comment": Object.freeze({ table: "rpc/member_translation_ai_post_comment", id: "id", fields: Object.freeze(["body"]), memberCommentSource: true }),
  "ai-service-member-review": Object.freeze({ table: "rpc/member_translation_ai_service_review", id: "id", fields: Object.freeze(["body"]), memberReviewSource: true }),
  question: Object.freeze({ table: "rpc/member_translation_question", id: "id", fields: Object.freeze(["title", "body"]), questionSource: "question" }),
  answer: Object.freeze({ table: "rpc/member_translation_answer", id: "id", fields: Object.freeze(["body"]), questionSource: "answer" }),
  "synthetic-question": Object.freeze({ table: "rpc/beta_synthetic_public_activities", id: "id", fields: Object.freeze(["title", "body"]), syntheticType: "question" }),
  "synthetic-answer": Object.freeze({ table: "rpc/beta_synthetic_public_activities", id: "id", fields: Object.freeze(["body"]), syntheticType: "answer" }),
  "ai-question-member-answer": Object.freeze({ table: "rpc/member_translation_ai_question_answer", id: "id", fields: Object.freeze(["body"]), memberAnswerSource: true }),
});

/** A field is a fixed server projection, never a client-controlled REST select. */
export function translationField(kind: unknown, field: unknown): Projection | null {
  if (typeof kind !== "string" || typeof field !== "string" || !Object.hasOwn(fields, kind)) return null;
  const spec = fields[kind];
  if (!spec.fields.includes(field)) return null;
  return Object.freeze({ table: spec.table, id: spec.id, field, status: spec.status, context: spec.context, syntheticType: spec.syntheticType, memberCommentSource: spec.memberCommentSource, memberReviewSource: spec.memberReviewSource, memberAnswerSource: spec.memberAnswerSource, questionSource: spec.questionSource });
}
