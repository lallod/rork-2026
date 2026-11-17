import { supabase } from "@/lib/supabase/client";

export async function requirePushAccount(expectedUserId: string): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !expectedUserId || data.session?.user.id !== expectedUserId || !data.session.access_token) {
    throw new Error("You must be signed in to register push notifications");
  }
  return data.session.access_token;
}
