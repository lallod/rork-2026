import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PropsWithChildren } from "react";
import { AppState } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useIsFocused } from "expo-router/react-navigation";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { isSupabaseAuthEnabled, isSupabasePasswordRecoveryPage, supabase } from "@/lib/supabase/client";
import { createMemberTranslationRuntime, type MemberTranslationRuntime } from "@/lib/translation/memberTranslationRuntime";
import type { TranslationCredential } from "@/lib/translation/memberTranslationTransport";
import type { MemberTranslationTextController, TranslationTextInput } from "@/lib/translation/memberTranslationText";

// Shipping this integration does not authorize processing or replace the server policy gates.
export const MEMBER_TRANSLATION_RUNTIME_ENABLED = false;
const TranslationContext = createContext<MemberTranslationRuntime | null>(null);
export const useMemberTranslation = () => useContext(TranslationContext);
const emptySubscribe = () => () => {};
const unavailable = () => "unavailable";

/** A caller must supply its current content-access guard, not just a cached row ID. */
export function useMemberTranslationField(input: TranslationTextInput | null, isAccessible: () => boolean) {
  const runtime = useMemberTranslation();
  const focused = useIsFocused();
  const viewKey = useSyncExternalStore(runtime?.subscribe ?? emptySubscribe, runtime?.getViewKey ?? unavailable, unavailable);
  const identity = useMemo(() => ({ kind: input?.kind, id: input?.id, field: input?.field, target: input?.target,
    original: input?.original, accessKey: input?.accessKey, focused, runtime, viewKey }),
  [input?.kind, input?.id, input?.field, input?.target, input?.original, input?.accessKey, focused, runtime, viewKey]);
  const latest = useRef({ identity, isAccessible }); latest.current = { identity, isAccessible };
  const [controller, setController] = useState<MemberTranslationTextController | null>(null);
  useEffect(() => {
    if (!runtime || !identity.focused || !identity.kind || !identity.id || !identity.field || !identity.target
      || !identity.original || !identity.accessKey || viewKey === "unavailable") { setController(null); return; }
    const field = runtime.createText({ kind: identity.kind, id: identity.id, field: identity.field, target: identity.target,
      original: identity.original, accessKey: identity.accessKey },
    () => latest.current.identity === identity && latest.current.isAccessible());
    setController(field);
    return () => field.dispose();
  }, [identity, runtime, viewKey]);
  return controller;
}

function EnabledMemberTranslationProvider({ children }: PropsWithChildren) {
  const access = useAppAccess();
  const latest = useRef(access); latest.current = access;
  const queryClient = useQueryClient();
  const [runtime, setRuntime] = useState<MemberTranslationRuntime | null>(null);
  useEffect(() => {
    const project = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? "";
    const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";
    const environment = () => isSupabaseAuthEnabled() && !isSupabasePasswordRecoveryPage
      && project === process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() && anonKey === process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
    if (!environment()) return;
    const credential = (value: Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"]): TranslationCredential | null =>
      value && !value.user.is_anonymous && value.expires_at
        ? { memberId: value.user.id, accessToken: value.access_token, expiresAt: value.expires_at } : null;
    const instance = createMemberTranslationRuntime({ enabled: true, project, anonKey, fetch,
      isEnvironmentCurrent: environment,
      isMemberCurrent: id => {
        const current = latest.current;
        return current.dataSourceMode === "live" && current.hasLiveAuthSession && current.hasLoadedStoredAccess
          && !current.hasSessionRestoreError && !current.requiresLegalConsent
          && current.authUserId === id && current.verifiedAuthUserId === id;
      },
      async readSession() {
        const result = await supabase.auth.getSession();
        if (result.error) throw new Error("TRANSLATION_UNAVAILABLE");
        return credential(result.data.session);
      },
      subscribeAuth(listener) {
        const { data: { subscription } } = supabase.auth.onAuthStateChange((event, value) => listener(event, credential(value)));
        return () => subscription.unsubscribe();
      },
    });
    instance.start(); instance.setActive(AppState.currentState === "active"); setRuntime(instance);
    const appState = AppState.addEventListener("change", state => instance.setActive(state === "active"));
    const blur = AppState.addEventListener("blur", () => instance.setActive(false));
    const focus = AppState.addEventListener("focus", () => instance.setActive(AppState.currentState === "active"));
    const query = queryClient.getQueryCache().subscribe(event => {
      if (event.type === "removed" || event.type === "updated") instance.invalidateContent();
    });
    return () => { appState.remove(); blur.remove(); focus.remove(); query(); instance.dispose(); };
  }, [queryClient]);
  useEffect(() => { runtime?.syncAccess(); }, [runtime, access]);
  return <TranslationContext.Provider value={runtime}>{children}</TranslationContext.Provider>;
}

export function MemberTranslationProvider({ children }: PropsWithChildren) {
  return MEMBER_TRANSLATION_RUNTIME_ENABLED
    ? <EnabledMemberTranslationProvider>{children}</EnabledMemberTranslationProvider>
    : <TranslationContext.Provider value={null}>{children}</TranslationContext.Provider>;
}
