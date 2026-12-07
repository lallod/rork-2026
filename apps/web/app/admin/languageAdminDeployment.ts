import { createLanguageAdminClient, type LanguageAdminConfiguration } from "./languageAdminClient";

// No approved live package/endpoint is configured. Never accept endpoints or flags from URL/storage.
export const APPROVED_LANGUAGE_ADMIN_DEPLOYMENT: LanguageAdminConfiguration | null = null;

export function openLanguageAdminConnection() {
  if (!APPROVED_LANGUAGE_ADMIN_DEPLOYMENT) return null;
  return createLanguageAdminClient(APPROVED_LANGUAGE_ADMIN_DEPLOYMENT, {
    journal: window.sessionStorage,
    session: async () => {
      const { getSupabaseClient } = await import("../../lib/supabase/client");
      const { data, error } = await getSupabaseClient().auth.getSession();
      if (error || !data.session) return null;
      return { actorId: data.session.user.id, token: data.session.access_token };
    },
  });
}
