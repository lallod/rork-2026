import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let member = uid(1), focused = true;
let state = { dataSourceMode: "live", hasLiveAuthSession: true, hasLoadedStoredAccess: true,
  hasSessionRestoreError: false, requiresLegalConsent: false, authUserId: member, verifiedAuthUserId: member };
let auth = { user: { id: member, is_anonymous: false }, access_token: "synthetic1.member.signature", expires_at: Math.floor(Date.now() / 1000) + 3600 };
let authListener: ((event: string, value: typeof auth | null) => void) | null = null;
const appListeners = new Map<string, Set<(state: string) => void>>();
export const stats = { reads: 0, authSubscriptions: 0, authCleanups: 0, requests: 0, aborted: 0 };
export const useAppAccess = () => useSyncExternalStore(subscribe, () => state);
export const useIsFocused = () => useSyncExternalStore(subscribe, () => focused);
export const isSupabaseAuthEnabled = () => true;
export const isSupabasePasswordRecoveryPage = false;
export const supabase = { auth: {
  async getSession() { stats.reads++; return { data: { session: auth }, error: null }; },
  onAuthStateChange(listener: typeof authListener) {
    stats.authSubscriptions++; authListener = listener;
    return { data: { subscription: { unsubscribe() { stats.authCleanups++; if (authListener === listener) authListener = null; } } } };
  },
} };
export const AppState = { currentState: "active", addEventListener(event: string, listener: (state: string) => void) {
  const set = appListeners.get(event) ?? new Set(); set.add(listener); appListeners.set(event, set);
  return { remove() { set.delete(listener); } };
} };
let receipt: Record<string, unknown> | null = null;
let hold = false, release: (() => void) | null = null;
const policy = { version: "synthetic-v1", provider: "cloudflare-workers-ai", model: "@cf/google/gemma-4-26b-a4b-it",
  enabled: true, memberProcessingApproved: true, languageQualityApproved: true };
export const syntheticFetch: typeof fetch = async (input, init) => {
  stats.requests++;
  init?.signal?.addEventListener("abort", () => { stats.aborted++; }, { once: true });
  if (hold) await new Promise<void>(resolve => { release = resolve; });
  const path = String(input), body = JSON.parse(String(init?.body));
  let response: unknown;
  if (path.endsWith("/member_translation_status")) response = { policy,
    member: { id: member, status: "active", adultVerified: true }, consent: receipt?.memberId === member ? receipt : null };
  else if (path.endsWith("/set_member_translation_consent")) {
    receipt = { id: uid(25), memberId: member, provider: policy.provider, policyVersion: body.policy_version_value,
      granted: body.granted_value, decidedAt: "2026-10-18T12:00:00.000Z", revokedAt: body.granted_value ? null : "2026-10-18T12:00:01.000Z" };
    response = receipt;
  } else response = { status: "review-required", memberDisplayApproved: false };
  return new Response(JSON.stringify(response), { headers: { "Content-Type": "application/json" } });
};
export const controls = {
  focus(value: boolean) { focused = value; notify(); },
  appState(value: string) { AppState.currentState = value; for (const listener of appListeners.get("change") ?? []) listener(value); },
  nativeFocus(value: boolean) { for (const listener of appListeners.get(value ? "focus" : "blur") ?? []) listener(""); },
  account(n: number) {
    member = uid(n); auth = { ...auth, user: { id: member, is_anonymous: false }, access_token: `synthetic${n}.member.signature` };
    state = { ...state, authUserId: member, verifiedAuthUserId: member }; notify(); authListener?.("SIGNED_IN", auth);
  },
  hold(value: boolean) { hold = value; if (!value) { release?.(); release = null; } },
  listeners() { return [...appListeners.values()].reduce((sum, set) => sum + set.size, 0); },
};
