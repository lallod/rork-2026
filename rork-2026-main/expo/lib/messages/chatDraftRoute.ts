import { buildChatRoute } from "@/lib/routing/params";
import { toLiveUserId } from "@/lib/api/userIds";

// Account-wide navigation additionally proves that the route points to its stored recipient.
export function chatDraftNavigation(scope: string, platform: string): { route: string; recipientId: string } | null {
  const route = chatDraftRoute(scope, platform);
  if (!route) return null;
  const address = JSON.parse(scope), parts = JSON.parse(address[3]);
  if (!parts[1]) return null;
  const recipientId = toLiveUserId(parts[1]);
  const expected = parts[2] ? `service:${parts[2]}:${recipientId}` : recipientId;
  return address[2] === expected ? { route, recipientId } : null;
}

// Only the original supported route fields may be reconstructed from local storage.
export function chatDraftRoute(scope: string, _platform: string): string | null {
  try {
    const address: unknown = JSON.parse(scope);
    if (!Array.isArray(address) || address.length !== 5 || !["local", "live"].includes(address[0])
      || !address.slice(1).every(value => typeof value === "string" && value.length > 0)
      || JSON.stringify(address) !== scope) return null;
    const parts: unknown = JSON.parse(address[3]);
    if (!Array.isArray(parts) || ![7, 8].includes(parts.length) || JSON.stringify(parts) !== address[3]
      || !parts.every(value => value === null || (typeof value === "string" && value.length > 0 && value.length <= 4000))
      || (!parts[1] && !parts[2]) || (parts.length === 8 && !parts[7])) return null;
    const keys = ["draftMessage", "userId", "providerId", "sharedServiceId", "sharedEventId", "sharedProfileId", "sharedPostId", "shareIntentId"];
    const params = Object.fromEntries(parts.map((value, index) => [keys[index], value ?? undefined]));
    const route = buildChatRoute(params);
    return route;
  } catch { return null; }
}
