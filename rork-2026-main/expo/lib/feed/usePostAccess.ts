import { useEffect, useMemo, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import { isRestrictedPost } from "./postAudience";
import { postAccess } from "./postAccess";
export { postAccess, invalidatePostAccess } from "./postAccess";

export function PostAccessRuntime() {
  const { authUserId, dataSourceMode } = useAppAccess();
  useEffect(() => {
    if (!isSupabaseAuthEnabled() || dataSourceMode !== "live") {
      postAccess.configure("", false);
      return;
    }
    const foreground = () => AppState.currentState === "active"
      && (Platform.OS !== "web" || typeof document === "undefined" || document.visibilityState === "visible");
    const refresh = () => { postAccess.configure(authUserId ?? "", foreground()); void postAccess.tick(); };
    refresh();
    const state = AppState.addEventListener("change", refresh);
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || session?.user.id !== authUserId) postAccess.configure("", false);
    });
    if (Platform.OS === "web" && typeof document !== "undefined") document.addEventListener("visibilitychange", refresh);
    const timer = setInterval(() => { void postAccess.tick(); }, 250);
    return () => {
      clearInterval(timer); state.remove(); subscription.unsubscribe();
      if (Platform.OS === "web" && typeof document !== "undefined") document.removeEventListener("visibilitychange", refresh);
      postAccess.configure("", false);
    };
  }, [authUserId, dataSourceMode]);
  return null;
}

export function usePostAccessIds(ids: string[]) {
  const { authUserId } = useAppAccess();
  const userId = authUserId ?? "";
  const key = JSON.stringify([...new Set(ids)].sort());
  const stableIds: string[] = useMemo(() => JSON.parse(key), [key]);
  useSyncExternalStore(postAccess.subscribe, postAccess.snapshot, postAccess.snapshot);
  useEffect(() => postAccess.watch(userId, stableIds), [userId, stableIds]);
  return { allowed: (id: string) => postAccess.allowed(userId, id),
    credential: (id: string) => postAccess.credential(userId, id) };
}

export function useVisiblePosts<T extends { id: string; visibility?: string }>(posts: T[]) {
  const access = usePostAccessIds(posts.filter(post => isRestrictedPost(post.visibility)).map(post => post.id));
  return posts.filter(post => !isRestrictedPost(post.visibility) || access.allowed(post.id));
}
