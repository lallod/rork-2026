import type { Session } from "@supabase/supabase-js";

export type GoogleWebOAuthResult = { session: Session; acceptLegalPolicies: boolean };

export async function startGoogleWebOAuth(_isRegistration: boolean, _acceptLegalPolicies: boolean, _isCurrent: () => boolean): Promise<void> {
  throw new Error("Google sign-in is not ready yet.");
}

export async function completeGoogleWebOAuth(_url: string, _isCurrent: () => boolean): Promise<GoogleWebOAuthResult | null> {
  return null;
}
