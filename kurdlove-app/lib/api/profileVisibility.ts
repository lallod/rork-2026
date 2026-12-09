import { captureApiAuthScope, requestJson } from "@/lib/api/client";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { createAccountSupabaseClient, isSupabaseAuthEnabled } from "@/lib/supabase/client";

type ProfileVisibility = "everyone" | "none";

export async function updateLiveProfileVisibility(
  userId: string,
  visibility: ProfileVisibility,
  isCurrent: () => boolean,
): Promise<ProfileVisibility> {
  const assertScreen = () => { if (!isCurrent()) throw new Error("Not signed in"); };
  assertScreen();
  if (isSupabaseAuthEnabled()) {
    const account = await captureSupabaseAccount(userId);
    try {
      const client = createAccountSupabaseClient(account.accessToken);
      const assertCurrent = () => { assertScreen(); account.assertCurrent(); };
      assertCurrent();
      const { data: profile, error: readError } = await client.from("profiles")
        .select("user_id,profile_visibility").eq("user_id", userId).is("deleted_at", null).maybeSingle();
      assertCurrent();
      if (readError || profile?.user_id !== userId) throw new Error("Could not verify profile status");

      // The existing user_settings trigger updates profiles in the same transaction.
      const { data, error } = await client.from("user_settings").upsert({
        user_id: userId, profile_visibility: visibility,
      }, { onConflict: "user_id" }).select("user_id,profile_visibility").single();
      assertCurrent();
      if (error || data?.user_id !== userId || data.profile_visibility !== visibility) {
        throw new Error("Could not save profile visibility");
      }
      const { data: saved, error: verifyError } = await client.from("profiles")
        .select("user_id,profile_visibility").eq("user_id", userId).is("deleted_at", null).maybeSingle();
      assertCurrent();
      if (verifyError || saved?.user_id !== userId || saved.profile_visibility !== visibility) {
        throw new Error("Could not verify profile visibility");
      }
      return visibility;
    } finally {
      account.dispose();
    }
  }

  const scope = await captureApiAuthScope();
  const assertCurrent = () => {
    assertScreen();
    if (!scope.token || !scope.isCurrent()) throw new Error("Not signed in");
  };
  assertCurrent();
  const headers = { Authorization: `Bearer ${scope.token}` };
  const authenticated = await requestJson<{ user?: { id?: string } }>("/api/auth/me", { headers });
  assertCurrent();
  if (authenticated.user?.id !== userId) throw new Error("Not signed in");
  const response = await requestJson<{ data?: { userId?: string; profileVisibility?: string } }>("/api/settings/preferences", {
    method: "PATCH", headers, body: JSON.stringify({ profileVisibility: visibility }),
  });
  assertCurrent();
  if (response.data?.userId !== userId || response.data.profileVisibility !== visibility) {
    throw new Error("Could not verify profile visibility");
  }
  return visibility;
}
