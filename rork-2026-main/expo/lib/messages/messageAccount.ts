import { captureApiAuthScope, requestJson } from "@/lib/api/client";
import { withPublicationAccount } from "@/lib/api/publicationAccount";
import { createAccountSupabaseClient, isSupabaseAuthEnabled } from "@/lib/supabase/client";

type MessageAccount = {
  userId: string;
  client: ReturnType<typeof createAccountSupabaseClient> | null;
  headers: Record<string, string>;
  assertCurrent: () => void;
};

export async function withMessageAccount<T>(userId: string, isCurrent: () => boolean, run: (account: MessageAccount) => Promise<T>): Promise<T> {
  const assertScreen = () => {
    if (!userId || !isCurrent()) throw new Error("Not signed in");
  };
  assertScreen();
  if (isSupabaseAuthEnabled()) {
    const result = await withPublicationAccount(userId, async account => {
      const assertCurrent = () => { assertScreen(); account.assertCurrent(); };
      assertCurrent();
      const result = await run({ ...account, headers: {}, assertCurrent });
      assertCurrent();
      return result;
    });
    assertScreen();
    return result;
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
  const result = await run({ userId, client: null, headers, assertCurrent });
  assertCurrent();
  return result;
}
