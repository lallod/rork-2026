import { withPublicationAccount, type PublicationAccount } from "./publicationAccount";
import { readSyntheticActivityEngagement } from "./syntheticInteractions";
import { fetchCommentAuthors } from "./commentAuthors";
import type { LivePostComment } from "./social";

const COMMENT_LIMIT = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const invalid = () => new Error("Could not load comments");
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
};
const uuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const date = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

function rows(data: unknown, limit = COMMENT_LIMIT): Record<string, unknown>[] {
  if (!Array.isArray(data) || data.length > limit) throw invalid();
  return data.map(record);
}

function mediaUrl(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw invalid();
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) throw invalid();
    return url.href;
  } catch { throw invalid(); }
}

function parseComments(data: unknown, postId: string, seeded: boolean): LivePostComment[] {
  const ids = new Set<string>();
  return rows(data).map((envelope) => {
    const row = record(envelope[seeded ? "activity" : "comment"]);
    const id = row.id;
    if (typeof id !== "string" || !uuid(seeded ? id.replace(/^ai:/, "") : id)
      || (seeded && !id.startsWith("ai:")) || ids.has(id)) throw invalid();
    ids.add(id);
    if (!text(row.body) || !count(row.likes)) throw invalid();
    if (seeded) {
      const actor = record(row.actor);
      if (row.parentId !== postId || row.activityType !== "post_comment" || row.isSynthetic !== true
        || !date(row.occurredAt) || !text(row.syntheticDisclosure) || !uuid(actor.id)
        || !text(actor.name) || actor.isSynthetic !== true || !text(actor.syntheticDisclosure)) throw invalid();
      return {
        id, postId, authorId: actor.id, body: `AI test \u00b7 ${row.body}`, likes: row.likes, liked: false,
        createdAt: row.occurredAt, isSynthetic: true, syntheticDisclosure: row.syntheticDisclosure,
        author: { id: actor.id, name: `${actor.name} \u00b7 AI test`, avatar: mediaUrl(actor.avatar) },
      };
    }
    if (row.postId !== postId || !uuid(row.authorId) || !date(row.createdAt)
      || typeof row.liked !== "boolean" || Array.from(row.body.trim()).length > 1000) throw invalid();
    return { id, postId, authorId: row.authorId, body: row.body, likes: row.likes, liked: row.liked, createdAt: row.createdAt };
  });
}


export async function fetchSyntheticPostComments(postId: string, expectedUserId: string, signal?: AbortSignal): Promise<LivePostComment[]> {
  if (!postId.startsWith("ai:") || !uuid(postId.slice(3))) throw invalid();
  return withPublicationAccount(expectedUserId, async (scope) => {
    const account: PublicationAccount = { ...scope, assertCurrent: () => {
      scope.assertCurrent();
      if (signal?.aborted) throw invalid();
    } };
    account.assertCurrent();
    const [seededResult, membersResult] = await Promise.all([
      account.client.rpc("beta_synthetic_public_activities", {
        activity_type_value: "post_comment", parent_activity_id_value: postId.slice(3),
        activity_id_value: null, result_limit: COMMENT_LIMIT,
      }),
      account.client.rpc("beta_synthetic_post_comments", { post_activity_id_value: postId.slice(3), result_limit: COMMENT_LIMIT }),
    ]);
    account.assertCurrent();
    if (seededResult.error) throw seededResult.error;
    if (membersResult.error) throw membersResult.error;
    const seeded = parseComments(seededResult.data, postId, true);
    const members = parseComments(membersResult.data, postId, false);
    const [engagement, authors] = await Promise.all([
      readSyntheticActivityEngagement(seeded.map((comment) => comment.id), account.client),
      fetchCommentAuthors([...new Set(members.map((comment) => comment.authorId))], account),
    ]);
    account.assertCurrent();
    for (const comment of seeded) {
      const current = engagement.get(comment.id);
      // Missing rows can mean content was hidden/removed between reads; do not invent engagement.
      if (!current || current.hidden) continue;
      if (!count(comment.likes + current.likeCount)) throw invalid();
      comment.likes += current.likeCount;
      comment.liked = current.liked;
    }
    return [
      ...seeded.filter((comment) => engagement.has(comment.id) && !engagement.get(comment.id)!.hidden),
      ...members.filter((comment) => authors.has(comment.authorId)).map((comment) => ({ ...comment, author: authors.get(comment.authorId)! })),
    ].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id)).slice(0, COMMENT_LIMIT);
  });
}
