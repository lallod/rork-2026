import { supabase } from "@/lib/supabase/client";

export async function captureSupabaseAccount(expectedUserId: string, signal?: AbortSignal) {
  let current = Boolean(expectedUserId);
  const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || (session && session.user.id !== expectedUserId)) current = false;
  });
  const assertCurrent = () => {
    if (!current || signal?.aborted) throw new Error("Not signed in");
  };
  const dispose = () => {
    current = false;
    subscription.unsubscribe();
    signal?.removeEventListener("abort", dispose);
  };
  signal?.addEventListener("abort", dispose, { once: true });
  try {
    assertCurrent();
    const { data, error } = await supabase.auth.getSession();
    if (error || data.session?.user.id !== expectedUserId) throw new Error("Not signed in");
    assertCurrent();
    const accessToken = data.session.access_token;
    return {
      userId: expectedUserId,
      accessToken,
      assertCurrent,
      isCurrent: () => current,
      async checkCurrent() {
        assertCurrent();
        const { data: latest, error: latestError } = await supabase.auth.getSession();
        if (latestError || latest.session?.user.id !== expectedUserId) current = false;
        assertCurrent();
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
