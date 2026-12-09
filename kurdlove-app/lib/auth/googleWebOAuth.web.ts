import { createClient } from "@supabase/supabase-js";
import * as Crypto from "expo-crypto";
import { supabase, isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { runAuthMutation } from "@/lib/auth/authMutations";
import { CURRENT_LEGAL_POLICY_VERSION } from "@/lib/legal/policies";
import type { GoogleWebOAuthResult } from "./googleWebOAuth";

const FAILURE = "Could not sign in with Google";
const MAX_AGE_MS = 15 * 60 * 1000;
let pending = false;
let oauthClient: ReturnType<typeof createClient> | undefined;

type Intent = {
  attempt: string;
  origin: string;
  mode: "login" | "register";
  policyVersion: string | null;
  createdAt: number;
  flowId?: string | null;
};

function browserContext() {
  if (typeof window === "undefined" || !isSupabaseAuthEnabled()) throw new Error(FAILURE);
  const origin = new URL(window.location.origin);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (origin.protocol !== "https:" && !(origin.protocol === "http:" && local)) throw new Error(FAILURE);
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !key) throw new Error(FAILURE);
  const storageKey = `kurdlove.google.pkce.${new URL(url).hostname}`;
  return { origin: origin.origin, storage: window.sessionStorage, storageKey, intentKey: `${storageKey}.intent`, url, key };
}

function client(context: ReturnType<typeof browserContext>) {
  // Separate PKCE storage leaves existing email, recovery and native flows unchanged.
  oauthClient ??= createClient(context.url, context.key, {
    auth: {
      flowType: "pkce", detectSessionInUrl: false, autoRefreshToken: false,
      persistSession: true, storageKey: context.storageKey, storage: context.storage,
    },
    global: {
      fetch: async (input, init) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try { return await fetch(input, { ...init, signal: controller.signal }); }
        finally { clearTimeout(timer); }
      },
    },
  });
  return oauthClient;
}

function clearAttempt(context: ReturnType<typeof browserContext>) {
  const keys = Array.from({ length: context.storage.length }, (_, index) => context.storage.key(index));
  for (const key of keys) {
    if (key && (key === context.intentKey || key === context.storageKey || key.startsWith(`${context.storageKey}-`))) {
      context.storage.removeItem(key);
    }
  }
}

async function assertSignedOut(isCurrent: () => boolean) {
  if (!isCurrent()) throw new Error(FAILURE);
  const { data, error } = await supabase.auth.getSession();
  if (error || data.session || !isCurrent()) throw new Error(FAILURE);
}

export async function startGoogleWebOAuth(isRegistration: boolean, acceptLegalPolicies: boolean, isCurrent: () => boolean): Promise<void> {
  if (pending || !isCurrent() || (isRegistration && !acceptLegalPolicies)) throw new Error(FAILURE);
  pending = true;
  let context: ReturnType<typeof browserContext> | undefined;
  try {
    context = browserContext();
    await assertSignedOut(isCurrent);
    clearAttempt(context);
    const intent: Intent = {
      attempt: Crypto.randomUUID(), origin: context.origin,
      mode: isRegistration ? "register" : "login",
      policyVersion: isRegistration && acceptLegalPolicies ? CURRENT_LEGAL_POLICY_VERSION : null,
      createdAt: Date.now(),
    };
    const redirect = new URL("/auth", context.origin);
    redirect.searchParams.set("provider", "google");
    redirect.searchParams.set("mode", intent.mode);
    redirect.searchParams.set("oauth_attempt", intent.attempt);
    const { data, error } = await client(context).auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: redirect.href, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
    });
    if (error || !data.url || !isCurrent()) throw new Error(FAILURE);
    const authorize = new URL(data.url);
    const expected = new URL("auth/v1/authorize", `${context.url.replace(/\/+$/u, "")}/`);
    if (authorize.origin !== expected.origin || authorize.pathname !== expected.pathname) throw new Error(FAILURE);
    intent.flowId = data.flowId;
    context.storage.setItem(context.intentKey, JSON.stringify(intent));
    // Refuse navigation if private-mode storage cannot preserve the intent.
    if (context.storage.getItem(context.intentKey) !== JSON.stringify(intent)) throw new Error(FAILURE);
    await assertSignedOut(isCurrent);
    window.location.assign(authorize.href);
  } catch {
    if (context) clearAttempt(context);
    throw new Error(FAILURE);
  } finally { pending = false; }
}

async function completeCallback(url: string, isCurrent: () => boolean): Promise<GoogleWebOAuthResult | null> {
  const callback = new URL(url);
  if (callback.searchParams.get("provider") !== "google") return null;
  const context = browserContext();
  if (pending || callback.origin !== context.origin || callback.pathname.replace(/\/+$/u, "") !== "/auth") throw new Error(FAILURE);
  const single = (name: string) => callback.searchParams.getAll(name).length <= 1;
  if (!["provider", "mode", "oauth_attempt", "code", "error", "error_code"].every(single)) throw new Error(FAILURE);
  const stored = context.storage.getItem(context.intentKey);
  const intent: Intent | null = stored ? JSON.parse(stored) : null;
  if (!intent || intent.origin !== context.origin || !intent.attempt
    || intent.attempt !== callback.searchParams.get("oauth_attempt")
    || !["login", "register"].includes(intent.mode) || intent.mode !== callback.searchParams.get("mode")
    || !Number.isFinite(intent.createdAt) || Date.now() < intent.createdAt || Date.now() - intent.createdAt > MAX_AGE_MS
    || (intent.mode === "register" && intent.policyVersion !== CURRENT_LEGAL_POLICY_VERSION)) throw new Error(FAILURE);

  pending = true;
  let unsubscribe: (() => void) | undefined;
  try {
    context.storage.removeItem(context.intentKey);
    window.history.replaceState(window.history.state, "", `/auth?mode=${intent.mode}`);
    const fragment = new URLSearchParams(callback.hash.slice(1));
    if (fragment.has("access_token") || fragment.has("refresh_token")
      || callback.searchParams.has("access_token") || callback.searchParams.has("refresh_token")) throw new Error(FAILURE);
    const providerError = callback.searchParams.get("error") || fragment.get("error");
    const errorCode = callback.searchParams.get("error_code") || fragment.get("error_code");
    if (providerError === "access_denied") return null;
    if (providerError || errorCode || !callback.searchParams.get("code")?.trim()) throw new Error(FAILURE);
    let accountChanged = false;
    const { data: subscription } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "INITIAL_SESSION") accountChanged = true;
    });
    unsubscribe = () => subscription.subscription.unsubscribe();
    const stillCurrent = () => isCurrent() && !accountChanged;
    await assertSignedOut(stillCurrent);
    const { data, error } = await client(context).auth.exchangeCodeForSession(
      callback.searchParams.get("code")!, intent.flowId ? { flowId: intent.flowId } : undefined,
    );
    if (error || !data.session?.access_token || !data.session.refresh_token || !data.user?.id
      || data.session.user.id !== data.user.id) throw new Error(FAILURE);
    clearAttempt(context);
    const accepted = intent.mode === "register" && intent.policyVersion === CURRENT_LEGAL_POLICY_VERSION;
    const session = await runAuthMutation(async () => {
      await assertSignedOut(stillCurrent);
      const result = await supabase.auth.setSession({ access_token: data.session.access_token, refresh_token: data.session.refresh_token });
      if (result.error || !result.data.session || result.data.session.user.id !== data.user.id) throw new Error(FAILURE);
      return result.data.session;
    });
    return { session, acceptLegalPolicies: accepted };
  } catch { throw new Error(FAILURE); }
  finally {
    unsubscribe?.();
    try { clearAttempt(context); }
    finally { pending = false; }
  }
}

export async function completeGoogleWebOAuth(url: string, isCurrent: () => boolean): Promise<GoogleWebOAuthResult | null> {
  try { return await completeCallback(url, isCurrent); }
  catch { throw new Error(FAILURE); }
}
