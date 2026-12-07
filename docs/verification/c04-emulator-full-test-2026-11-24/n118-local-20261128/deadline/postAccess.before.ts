import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { createAccountSupabaseClient } from "@/lib/supabase/client";
import { PostAccessStore } from "./postAccessStore";

export const postAccess = new PostAccessStore(async (userId, ids) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  const scope = await captureSupabaseAccount(userId, controller.signal).catch(error => { clearTimeout(timer); throw error; });
  try {
    const client = createAccountSupabaseClient(scope.accessToken, controller.signal);
    const { data, error } = await client.rpc("read_post_access", { post_ids: ids });
    await scope.checkCurrent();
    if (error || !Array.isArray(data) || data.some(row => !ids.includes(row.id)
      || !["public", "private", "followers"].includes(row.visibility))) throw new Error("Post unavailable");
    return { ids: data.map(row => row.id), accessToken: scope.accessToken };
  } finally { clearTimeout(timer); controller.abort(); scope.dispose(); }
});

export function invalidatePostAccess() { postAccess.invalidate(); }
export function suspendPostAccess(userId: string) { return postAccess.pause(userId); }

