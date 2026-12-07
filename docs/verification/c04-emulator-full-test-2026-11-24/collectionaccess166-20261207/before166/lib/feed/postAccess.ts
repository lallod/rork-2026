import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { createAccountSupabaseClient } from "@/lib/supabase/client";
import { PostAccessStore } from "./postAccessStore";

export const postAccess = new PostAccessStore(async (userId, ids) => {
  const controller = new AbortController();
  let scope: Awaited<ReturnType<typeof captureSupabaseAccount>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Auth/session locks do not necessarily observe AbortSignal. Settle the read
  // as well as aborting transport, so a stalled dependency cannot block renewal.
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("Post access check timed out"));
    }, 10000);
  });
  const read = async () => {
    scope = await captureSupabaseAccount(userId, controller.signal);
    scope.assertCurrent();
    const client = createAccountSupabaseClient(scope.accessToken, controller.signal);
    const { data, error } = await client.rpc("read_post_access", { post_ids: ids });
    await scope.checkCurrent();
    if (error || !Array.isArray(data) || data.some(row => !ids.includes(row.id)
      || !["public", "private", "followers"].includes(row.visibility))) throw new Error("Post unavailable");
    return { ids: data.map(row => row.id), accessToken: scope.accessToken };
  };
  try {
    return await Promise.race([read(), deadline]);
  } finally { clearTimeout(timer); controller.abort(); scope?.dispose(); }
});

export function invalidatePostAccess() { postAccess.invalidate(); }
export function suspendPostAccess(userId: string) { return postAccess.pause(userId); }

