import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { createAccountSupabaseClient } from "@/lib/supabase/client";

export type PublicationAccount = {
  userId: string;
  client: ReturnType<typeof createAccountSupabaseClient>;
  assertCurrent: () => void;
};

export async function withPublicationAccount<T>(
  userId: string,
  run: (account: PublicationAccount) => Promise<T>,
  timeoutMs?: number,
): Promise<T> {
  const controller = timeoutMs === undefined ? undefined : new AbortController();
  let scope: Awaited<ReturnType<typeof captureSupabaseAccount>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const operation = async () => {
    scope = await captureSupabaseAccount(userId, controller?.signal);
    const client = createAccountSupabaseClient(scope.accessToken, controller?.signal);
    await scope.checkCurrent();
    const result = await run({ userId: scope.userId, client, assertCurrent: scope.assertCurrent });
    await scope.checkCurrent();
    return result;
  };
  try {
    if (!controller) return await operation();
    // Abort transport and the account scope, not just the waiting screen.
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("Could not confirm publication"));
      }, timeoutMs);
    });
    return await Promise.race([operation(), deadline]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    controller?.abort();
    scope?.dispose();
  }
}

export async function confirmPublication<T extends { id: string }>({
  id, account, insert, findExisting,
}: {
  id: string;
  account: PublicationAccount;
  insert: () => PromiseLike<{ data: T | null; error: unknown }>;
  findExisting: () => PromiseLike<{ data: T | null; error: unknown }>;
}): Promise<T> {
  account.assertCurrent();
  let writeError: unknown;
  try {
    const { data, error } = await insert();
    account.assertCurrent();
    if (error) throw error;
    if (data?.id === id) return data;
    throw new Error("Could not confirm publication");
  } catch (error) {
    writeError = error;
  }

  // A failed response can follow a committed insert. Read once; never create a new ID here.
  account.assertCurrent();
  try {
    const { data, error } = await findExisting();
    account.assertCurrent();
    if (!error && data?.id === id) return data;
  } catch {
    account.assertCurrent();
  }
  throw writeError;
}
