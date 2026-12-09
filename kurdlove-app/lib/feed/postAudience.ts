export type PostAudience = "public" | "followers" | "private";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const prefix = "kurd-love-post:";

export function normalizePostAudience(value: unknown): PostAudience {
  if (value === "public" || value === "Public") return "public";
  if (value === "followers" || value === "Followers") return "followers";
  if (value === "private" || value === "Private") return "private";
  throw new Error("Post visibility is not available. Your draft has not been published.");
}

export function isRestrictedPost(value?: string): boolean {
  return value !== undefined && value !== "public" && value !== "Public";
}

export function protectedPostMediaReference(postId: string, assetId: string): string {
  if (!uuid.test(postId) || !uuid.test(assetId)) throw new Error("Media preview unavailable");
  return `${prefix}${postId}/${assetId}`;
}

export function parseProtectedPostMedia(value: string) {
  if (!value.startsWith(prefix)) return null;
  const parts = value.slice(prefix.length).split("/");
  return parts.length === 2 && parts.every(part => uuid.test(part))
    ? { postId: parts[0], assetId: parts[1] } : null;
}

export function isProtectedPostPath(bucket?: string | null, path?: string | null) {
  return bucket === "post-media" && path?.split("/")[1] === "restricted-posts";
}
