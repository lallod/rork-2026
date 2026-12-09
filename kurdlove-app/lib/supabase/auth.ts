import { createAccountSupabaseClient, supabase } from "@/lib/supabase/client";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { runAuthMutation } from "@/lib/auth/authMutations";
import * as QueryParams from "expo-auth-session/build/QueryParams";
import { Platform } from "react-native";
import { fetchMyLegalConsentStatus } from "@/lib/api/legal";
import { getActiveLanguage } from "@/lib/i18n";

const CONFIGURED_SUPABASE_EMAIL_REDIRECT_URL = process.env.EXPO_PUBLIC_SUPABASE_EMAIL_REDIRECT_URL?.trim();
const FALLBACK_PUBLIC_EMAIL_REDIRECT_URL = "https://kurdlove-beta.pages.dev/auth";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const UNAVAILABLE_PROFILE_STATUSES = new Set(["hidden", "suspended", "deleted"]);

function normalizePublicEmailRedirectUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;

  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || LOOPBACK_HOSTS.has(url.hostname)) return undefined;

    url.pathname = "/auth";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return undefined;
  }
}

export function getSupabaseEmailRedirectUrl(): string {
  const configuredUrl = normalizePublicEmailRedirectUrl(CONFIGURED_SUPABASE_EMAIL_REDIRECT_URL);
  if (configuredUrl) return configuredUrl;

  if (Platform.OS === "web" && typeof window !== "undefined" && window.location.origin) {
    const currentPublicOrigin = normalizePublicEmailRedirectUrl(window.location.origin);
    if (currentPublicOrigin) return currentPublicOrigin;
  }

  return FALLBACK_PUBLIC_EMAIL_REDIRECT_URL;
}

export interface SupabaseAuthUser {
  id: string;
  email: string;
  displayName: string;
  onboardingComplete: boolean;
  profileCompletionScore: number;
  role: string;
  requiresLegalConsent: boolean;
}

export function assertSupabaseProfileCanSignIn(profile: Record<string, unknown> | null): void {
  if (!profile) return;

  const status = typeof profile.status === "string" ? profile.status : "";
  if (profile.deleted_at || profile.is_synthetic_user === true || UNAVAILABLE_PROFILE_STATUSES.has(status)) {
    throw new Error("This account is unavailable.");
  }
}

function normalizeProfile(userId: string, email: string | undefined, profile: Record<string, unknown> | null, requiresLegalConsent: boolean): SupabaseAuthUser {
  const completionScore = typeof profile?.completion_score === "number" ? profile.completion_score : 0;
  const isLaunchReadyProfile = Boolean(profile?.profile_completed_at)
    && profile?.status === "active"
    && completionScore >= 70;

  return {
    id: userId,
    email: email ?? "",
    displayName: typeof profile?.display_name === "string" ? profile.display_name : "",
    onboardingComplete: isLaunchReadyProfile,
    profileCompletionScore: completionScore,
    role: typeof profile?.role === "string" ? profile.role : "member",
    requiresLegalConsent,
  };
}

export async function fetchSupabaseAuthUser(expectedUserId?: string): Promise<SupabaseAuthUser | null> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session?.user) return null;

  const user = sessionData.session.user;
  if (expectedUserId && user.id !== expectedUserId) throw new Error("Not signed in");
  const account = await captureSupabaseAccount(user.id);
  try {
    const client = createAccountSupabaseClient(account.accessToken);
    const { data: profile, error: profileError } = await client
      .from("profiles")
      .select("display_name, role, status, deleted_at, is_synthetic_user, profile_completed_at, completion_score")
      .eq("user_id", user.id)
      .maybeSingle();

    account.assertCurrent();
    if (profileError) throw profileError;

    assertSupabaseProfileCanSignIn(profile);
    const consentStatus = await fetchMyLegalConsentStatus(client);
    account.assertCurrent();

    return normalizeProfile(user.id, user.email, profile, consentStatus.requiresConsent);
  } finally {
    account.dispose();
  }
}

export type SupabaseEmailRegistrationMetadata = {
  displayName: string;
  gender: "male" | "female" | "non-binary";
  birthDate?: string;
};

export async function signUpWithSupabaseEmail(email: string, password: string, metadata: SupabaseEmailRegistrationMetadata) {
  const emailRedirectTo = getSupabaseEmailRedirectUrl();
  // Capture the choice before the auth queue; metadata is presentation only, never authorization.
  const appLanguage = getActiveLanguage() === "ckb" ? "ckb" : "en";
  const { data, error } = await runAuthMutation(() => supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo,
      data: {
        display_name: metadata.displayName,
        registration_gender: metadata.gender,
        registration_birth_date: metadata.birthDate || null,
        registration_pending: true,
        app_language: appLanguage,
      },
    },
  }));

  if (error) {
    throw error;
  }

  return data;
}

function getPasswordRecoveryRedirectUrl(): string | undefined {
  const emailRedirectUrl = getSupabaseEmailRedirectUrl();
  if (!emailRedirectUrl) return undefined;

  const separator = emailRedirectUrl.includes("?") ? "&" : "?";
  return `${emailRedirectUrl}${separator}mode=recovery`;
}

export async function requestSupabasePasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: getPasswordRecoveryRedirectUrl(),
  });
  if (error) throw error;
}

export async function completeSupabasePasswordRecovery(url: string): Promise<string | null> {
  const { params, errorCode } = QueryParams.getQueryParams(url);
  const isRecoveryUrl = params.type === "recovery" || params.mode === "recovery" || url.includes("mode=recovery");
  if (!isRecoveryUrl) return null;

  try {
    if (errorCode) {
      throw new Error(params.error_description || errorCode);
    }

    if (params.code) {
      const { data, error } = await runAuthMutation(() => supabase.auth.exchangeCodeForSession(params.code));
      if (error) throw error;
      return data.session?.user.id ?? null;
    }

    if (params.access_token && params.refresh_token) {
      const { data, error } = await runAuthMutation(() => supabase.auth.setSession({
        access_token: params.access_token,
        refresh_token: params.refresh_token,
      }));
      if (error) throw error;
      return data.session?.user.id ?? null;
    }

    return null;
  } finally {
    if (Platform.OS === "web" && typeof window !== "undefined" && window.location.href === url) {
      const clean = new URL(url);
      for (const key of ["code", "access_token", "refresh_token", "token_type", "expires_in", "expires_at", "error", "error_code", "error_description"]) {
        clean.searchParams.delete(key);
      }
      clean.hash = "";
      window.history.replaceState(window.history.state, "", `${clean.pathname}${clean.search}`);
    }
  }
}

export async function updateSupabasePassword(password: string, expectedUserId: string, isCurrent = () => true): Promise<void> {
  const { error } = await updateSupabaseAuthUser({ password }, expectedUserId, isCurrent);
  if (error) throw error;
}

export async function updateSupabaseAuthUser(
  attributes: Parameters<typeof supabase.auth.updateUser>[0],
  expectedUserId: string,
  isCurrent = () => true,
) {
  const account = await captureSupabaseAccount(expectedUserId);
  try {
    return await runAuthMutation(async () => {
      account.assertCurrent();
      if (!isCurrent()) throw new Error("Not signed in");
      await account.checkCurrent();
      if (!isCurrent()) throw new Error("Not signed in");
      const result = await supabase.auth.updateUser(attributes);
      account.assertCurrent();
      if (!isCurrent()) throw new Error("Not signed in");
      return result;
    });
  } finally {
    account.dispose();
  }
}

// Presentation only. Admin access still requires the dashboard's server-side role checks.
export async function isSupabasePasswordRecoveryAdmin(): Promise<boolean> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("user_id", data.user.id)
      .abortSignal(controller.signal)
      .maybeSingle();

    return !profileError && (profile?.role === "admin" || profile?.role === "super_admin");
  } finally {
    clearTimeout(timeout);
  }
}

export async function signInWithSupabaseEmail(email: string, password: string) {
  const { data, error } = await runAuthMutation(() => supabase.auth.signInWithPassword({ email, password }));
  if (error) {
    throw error;
  }
  return data;
}

export async function signInWithSupabaseGoogleIdToken(idToken: string, nonce?: string) {
  const { data, error } = await runAuthMutation(() => supabase.auth.signInWithIdToken({
    provider: "google",
    token: idToken,
    ...(nonce ? { nonce } : {}),
  }));

  if (error) {
    throw error;
  }

  return data;
}

export async function signInWithSupabaseAppleIdToken(idToken: string, nonce: string) {
  const { data, error } = await runAuthMutation(() => supabase.auth.signInWithIdToken({
    provider: "apple",
    token: idToken,
    nonce,
  }));

  if (error) {
    throw error;
  }

  return data;
}

function getSupabaseSocialRedirectUrl(provider: "apple", isRegistration: boolean): string | undefined {
  if (Platform.OS !== "web" || typeof window === "undefined" || !window.location.origin) {
    return undefined;
  }

  const mode = isRegistration ? "register" : "login";
  return `${window.location.origin.replace(/\/+$/u, "")}/auth?provider=${provider}&mode=${mode}`;
}

export async function startSupabaseAppleOAuth(isRegistration: boolean): Promise<void> {
  if (Platform.OS !== "web") {
    throw new Error("Apple web sign-in is only available in the browser.");
  }

  const redirectTo = getSupabaseSocialRedirectUrl("apple", isRegistration);
  const { error } = await runAuthMutation(() => supabase.auth.signInWithOAuth({
    provider: "apple",
    options: redirectTo ? { redirectTo } : undefined,
  }));
  if (error) throw error;
}

export async function completeSupabaseAppleOAuth(url: string) {
  const { params, errorCode } = QueryParams.getQueryParams(url);
  if (params.provider !== "apple" || params.type === "recovery" || params.mode === "recovery") {
    return null;
  }
  if (errorCode) throw new Error(params.error_description || errorCode);
  if (params.code) {
    const { data, error } = await runAuthMutation(() => supabase.auth.exchangeCodeForSession(params.code));
    if (error) throw error;
    return data.session;
  }

  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function signOutSupabase(expectedUserId: string, isCurrent = () => true, scope: "local" | "global" = "global") {
  if (!expectedUserId || !isCurrent()) return false;
  const account = await captureSupabaseAccount(expectedUserId);
  try {
    return await runAuthMutation(async () => {
      if (!isCurrent() || !account.isCurrent()) return false;
      await account.checkCurrent();
      if (!isCurrent()) return false;
      const { error } = await supabase.auth.signOut({ scope });
      if (error) throw error;
      return true;
    });
  } finally {
    account.dispose();
  }
}
