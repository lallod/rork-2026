import { capturePushApiAccount } from "@/lib/api/push";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";

export async function capturePushRecipient(expectedUserId: string) {
  if (typeof expectedUserId !== "string" || !expectedUserId || expectedUserId.length > 128
    || expectedUserId.trim() !== expectedUserId || /[\u0000-\u001f\u007f]/.test(expectedUserId)) {
    throw new Error("You must be signed in to access notifications");
  }
  if (isSupabaseAuthEnabled()) {
    const account = await captureSupabaseAccount(expectedUserId);
    if (!account.accessToken) {
      account.dispose();
      throw new Error("You must be signed in to access notifications");
    }
    return account;
  }
  const account = await capturePushApiAccount(expectedUserId);
  let disposed = false;
  const assertCurrent = () => {
    if (disposed) throw new Error("You must be signed in to access notifications");
    account.assertCurrent();
  };
  return {
    assertCurrent,
    checkCurrent: async () => { assertCurrent(); },
    dispose: () => { disposed = true; },
  };
}
