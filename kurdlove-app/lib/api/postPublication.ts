import { v5 as uuidV5 } from "uuid";
import type { PublicationAccount } from "./publicationAccount";

export type PostPublicationMedia = {
  id: string;
  post_id: string;
  media_asset_id: string | null;
  media_url: string | null;
  media_type: string;
  sort_order: number;
};

const mediaColumns = "id,post_id,media_asset_id,media_url,media_type,sort_order,deleted_at";

export function isPublicPostVisibility(visibility: unknown): boolean {
  return visibility === "Public" || visibility === "public";
}

export function postMediaAttemptId(postId: string, index: number): string {
  return uuidV5(`post-media:${index}`, postId);
}

function missingMedia(expected: PostPublicationMedia[], data: unknown): PostPublicationMedia[] {
  if (!Array.isArray(data)) throw new Error("Could not confirm publication");
  const byId = new Map(expected.map((row) => [row.id, row]));
  const seen = new Set<string>();
  for (const row of data) {
    const wanted = byId.get(row?.id);
    if (!wanted || seen.has(row.id) || row.deleted_at !== null
      || row.post_id !== wanted.post_id || row.media_asset_id !== wanted.media_asset_id
      || row.media_url !== wanted.media_url || row.media_type !== wanted.media_type
      || row.sort_order !== wanted.sort_order) {
      throw new Error("Could not confirm publication");
    }
    seen.add(row.id);
  }
  return expected.filter((row) => !seen.has(row.id));
}

export async function confirmPostMedia(account: PublicationAccount, postId: string, expected: PostPublicationMedia[]): Promise<void> {
  const read = async () => {
    account.assertCurrent();
    const { data, error } = await account.client.from("post_media").select(mediaColumns).eq("post_id", postId);
    account.assertCurrent();
    if (error) throw error;
    return missingMedia(expected, data);
  };

  // Read before retrying a batch: already attached media must never be replaced or duplicated.
  const missing = await read();
  if (missing.length === 0) return;
  let writeError: unknown;
  try {
    account.assertCurrent();
    const { data, error } = await account.client.from("post_media").insert(missing).select(mediaColumns);
    account.assertCurrent();
    if (error) throw error;
    if (missingMedia(missing, data).length > 0) throw new Error("Could not confirm publication");
    return;
  } catch (error) {
    writeError = error;
  }

  account.assertCurrent();
  try {
    if ((await read()).length === 0) return;
  } catch {
    account.assertCurrent();
  }
  throw writeError;
}
