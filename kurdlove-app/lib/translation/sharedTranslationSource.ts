import { withPublicationAccount } from "@/lib/api/publicationAccount";

export type SharedTranslationSource = Readonly<{
  kind: "post" | "event";
  id: string;
  field: "body" | "title";
  original: string;
  ownerId: string;
  memberId: string;
}>;
export type SharedPreviewMode = "stored" | "exact";

const uuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export function isSharedTranslationReference(kind: string, id: string, memberId: string) {
  return (kind === "post" || kind === "event") && uuid(id) && uuid(memberId);
}

/** Read the full field with the member's JWT; a 300-character share preview is not the source. */
export async function readSharedTranslationSource(kind: string, id: string, memberId: string,
  signal: AbortSignal, isCurrent: () => boolean): Promise<SharedTranslationSource | null> {
  if (!isSharedTranslationReference(kind, id, memberId) || signal.aborted || !isCurrent()) return null;
  return withPublicationAccount(memberId, async account => {
    const assertCurrent = () => {
      account.assertCurrent();
      if (signal.aborted || !isCurrent()) throw new Error("TRANSLATION_UNAVAILABLE");
    };
    assertCurrent();
    const isPost = kind === "post", field = isPost ? "body" : "title", owner = isPost ? "author_id" : "organizer_id";
    const { data, error } = await account.client.from(isPost ? "posts" : "events")
      .select(`id,${field},${owner},status,deleted_at`).eq("id", id).eq("status", "approved")
      .is("deleted_at", null).limit(2).abortSignal(signal);
    assertCurrent();
    if (error || !Array.isArray(data) || data.length !== 1) return null;
    if (!data[0] || typeof data[0] !== "object" || Array.isArray(data[0])) return null;
    const row = data[0] as unknown as Record<string, unknown>;
    const text = row[field], ownerId = row[owner];
    if (row.id !== id || row.status !== "approved" || row.deleted_at !== null
      || typeof ownerId !== "string" || !uuid(ownerId) || typeof text !== "string" || !text.trim()
      || text.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return null;
    return Object.freeze({ kind: isPost ? "post" : "event", id, field, original: text, ownerId, memberId });
  });
}

export function matchesSharedTranslation(source: SharedTranslationSource | null | undefined,
  kind: string, id: string, memberId: string, preview: string, mode: SharedPreviewMode = "stored") {
  return Boolean(source && source.kind === kind && source.id === id && source.memberId === memberId
    // PostgreSQL left(text, 300) counts code points, not UTF-16 code units.
    && (mode === "exact" ? source.original : Array.from(source.original).slice(0, 300).join("")) === preview);
}
