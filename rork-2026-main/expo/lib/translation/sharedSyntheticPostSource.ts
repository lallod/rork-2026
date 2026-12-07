import { withPublicationAccount } from "@/lib/api/publicationAccount";
import { readSyntheticPostTranslationSource, syntheticPostReference } from "./syntheticPostTranslationSource";

export type SharedSyntheticPostSource = Readonly<{
  kind: "synthetic-post"; field: "caption"; id: string; routeId: string;
  ownerId: string; memberId: string; original: string; preview: string;
}>;
const previewOf = (text: string) => Array.from(`AI test: ${text}`).slice(0, 300).join("");

export function isSharedSyntheticPostReference(kind: string, id: string, memberId: string) {
  return kind === "post" && Boolean(syntheticPostReference("post", id, undefined, memberId));
}

/** The current share projection must agree with the complete, independently authorized caption. */
export async function readSharedSyntheticPostSource(kind: string, routeId: string, memberId: string,
  signal: AbortSignal, isCurrent: () => boolean): Promise<SharedSyntheticPostSource | null> {
  if (!isSharedSyntheticPostReference(kind, routeId, memberId) || signal.aborted || !isCurrent()) return null;
  const source = await readSyntheticPostTranslationSource("post", routeId, undefined, memberId, signal, isCurrent);
  if (!source || source.kind !== "synthetic-post" || source.field !== "caption" || source.parentId !== null
    || signal.aborted || !isCurrent()) return null;
  return withPublicationAccount(memberId, async account => {
    const assertCurrent = () => {
      account.assertCurrent();
      if (signal.aborted || !isCurrent()) throw new Error("TRANSLATION_UNAVAILABLE");
    };
    assertCurrent();
    const { data, error } = await account.client.rpc("beta_message_shared_entities", {
      entities: [{ type: "post", id: source.id }],
    }).abortSignal(signal);
    assertCurrent();
    if (error || !Array.isArray(data) || data.length !== 1) return null;
    const row = data[0] as Record<string, unknown> | null;
    if (!row || typeof row !== "object" || Array.isArray(row) || row.type !== "post" || row.id !== source.id
      || row.routeId !== routeId || row.isSynthetic !== true || row.title !== previewOf(source.original)) return null;
    return Object.freeze({ kind: "synthetic-post", field: "caption", id: source.id, routeId, ownerId: source.ownerId,
      memberId, original: source.original, preview: row.title as string });
  });
}

export function matchesSharedSyntheticPost(source: SharedSyntheticPostSource | null | undefined,
  kind: string, routeId: string, memberId: string, preview: string) {
  return Boolean(source && isSharedSyntheticPostReference(kind, routeId, memberId)
    && source.kind === "synthetic-post" && source.field === "caption" && source.id === routeId.slice(3)
    && source.routeId === routeId && source.memberId === memberId && source.preview === preview
    && source.preview === previewOf(source.original));
}
