import { supabase } from "@/lib/supabase/client";

export async function requireMembershipAccount(expectedUserId: string): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !expectedUserId || data.user?.id !== expectedUserId) {
    throw new Error("You must be signed in to load membership");
  }
  // getUser may finish after a different local session has already been installed.
  const { data: current, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || current.session?.user.id !== expectedUserId) {
    throw new Error("You must be signed in to load membership");
  }
  return expectedUserId;
}
