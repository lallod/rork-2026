import { getApiBaseUrl } from "@/lib/api/client";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";

// Capture the build's backend once; a pending operation must not change owners.
const project = (() => {
  try {
    const supabase = isSupabaseAuthEnabled();
    const value = supabase ? process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() : getApiBaseUrl();
    const url = new URL(value ?? "");
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password
      || url.search || url.hash || (supabase && url.pathname !== "/")) return null;
    const identity = supabase ? url.origin : `api:${url.origin}${url.pathname.replace(/\/$/, "")}`;
    return identity.length <= 2048 ? identity : null;
  } catch { return null; }
})();

export function getChatDraftProject(): string | null { return project; }

export function isChatDraftProject(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const api = value.startsWith("api:"), url = new URL(api ? value.slice(4) : value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash
      && value === (api ? `api:${url.origin}${url.pathname.replace(/\/$/, "")}` : url.origin);
  } catch { return false; }
}

export function chatDraftScope(mode: string, owner: string, recipient: string, context: string): string {
  // An invalid configuration yields an unusable scope, never an unscoped write.
  return JSON.stringify([mode, owner, recipient, context, project]);
}
