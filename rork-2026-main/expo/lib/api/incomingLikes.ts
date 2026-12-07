import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { withPublicationAccount } from "./publicationAccount";
import { fetchSupabaseProfileAvatars } from "./profiles";

export type IncomingLikeCursor = { createdAt: string; profileId: string };
export type IncomingLike = IncomingLikeCursor & {
  name: string;
  age: number;
  verified: boolean;
  action: "like" | "superlike";
  avatar: string;
};
export type IncomingLikesPage = { items: IncomingLike[]; nextCursor: IncomingLikeCursor | null };

const PAGE_SIZE = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const timestamp = (value: unknown): value is string => typeof value === "string"
  && value.length <= 40 && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));

export function parseIncomingLikes(value: unknown, userId: string): IncomingLikesPage {
  if (!Array.isArray(value) || value.length > PAGE_SIZE + 1) throw new Error("Invalid incoming likes");
  const seen = new Set<string>();
  const rows = value.map((row): IncomingLike => {
    if (!row || typeof row !== "object" || row.viewer_id !== userId
      || !UUID.test(row.profile_id) || row.profile_id === userId || seen.has(row.profile_id)
      || typeof row.display_name !== "string" || !row.display_name.trim() || row.display_name.length > 200
      || !Number.isInteger(row.age) || row.age < 18 || row.age > 150
      || typeof row.verified !== "boolean" || !["like", "superlike"].includes(row.action)
      || !timestamp(row.created_at)) throw new Error("Invalid incoming likes");
    seen.add(row.profile_id);
    return { profileId: row.profile_id, name: row.display_name, age: row.age,
      verified: row.verified, action: row.action, createdAt: row.created_at, avatar: "" };
  });
  const items = rows.slice(0, PAGE_SIZE);
  const last = items[items.length - 1];
  return {
    items,
    nextCursor: rows.length > PAGE_SIZE ? { createdAt: last.createdAt, profileId: last.profileId } : null,
  };
}

export async function fetchIncomingLikes(userId: string, cursor: IncomingLikeCursor | null = null): Promise<IncomingLikesPage> {
  if (!UUID.test(userId) || !isSupabaseAuthEnabled()) throw new Error("Incoming likes unavailable");
  if (cursor && (!UUID.test(cursor.profileId) || !timestamp(cursor.createdAt))) throw new Error("Invalid cursor");
  return withPublicationAccount(userId, async account => {
    account.assertCurrent();
    const { data, error } = await account.client.rpc("my_incoming_dating_likes", {
      before_created_at: cursor?.createdAt ?? null,
      before_profile_id: cursor?.profileId ?? null,
    });
    account.assertCurrent();
    if (error) throw error;
    const page = parseIncomingLikes(data, userId);
    const avatars = await fetchSupabaseProfileAvatars(page.items.map(item => item.profileId), account);
    account.assertCurrent();
    return { ...page, items: page.items.map(item => ({ ...item, avatar: avatars.get(item.profileId) ?? "" })) };
  });
}
