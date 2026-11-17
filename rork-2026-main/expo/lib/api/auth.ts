import { apiClient, captureApiAuthScope, requestJson } from "@/lib/api/client";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { disconnectNativePurchases } from "@/lib/payments/nativePurchases";
import { setApiAuthToken } from "@/lib/api/client";
import { assertSupabaseProfileCanSignIn, completeSupabaseAppleOAuth, fetchSupabaseAuthUser, signInWithSupabaseAppleIdToken, signInWithSupabaseEmail, signInWithSupabaseGoogleIdToken, signOutSupabase, signUpWithSupabaseEmail, startSupabaseAppleOAuth, updateSupabaseAuthUser } from "@/lib/supabase/auth";
import { createAccountSupabaseClient, isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import { acceptCurrentLegalPolicies } from "@/lib/api/legal";
import { isAcceptableNewPassword } from "@/lib/auth/passwordPolicy";
import { completeGoogleWebOAuth } from "@/lib/auth/googleWebOAuth";
import { captureLocalEventRecoveryDeletion } from "@/lib/events/localEventRecovery";
import { captureLiveEventRecoveryDeletion } from "@/lib/events/liveEventRecovery";
import { captureLiveServiceRecoveryDeletion } from "@/lib/services/liveServiceRecovery";
import { captureServiceMediaEditRecoveryDeletion } from "@/lib/services/serviceMediaEditRecovery";
import { captureReportRecoveryDeletion } from "@/lib/moderation/reportRecovery";
import { captureStoryRecoveryDeletion } from "@/lib/stories/storyPublicationJournal";
import { captureCameraInterruptionDeletion } from "@/lib/media/cameraInterruption";
import { captureVerificationRecoveryDeletion } from "@/lib/supabase/verificationAttempt";
import { captureChatDraftDeletion } from "@/lib/messages/chatDraft";
import { captureMessageOutboxDeletion } from "@/lib/messages/messageOutbox";
import { captureOnboardingDraftDeletion } from "@/lib/onboarding/onboardingDraft";
import { observeLocalRecoveryCleanup } from "@/lib/privacy/localCleanupStatus";

export interface LiveAuthUser {
  id: string;
  email: string;
  displayName: string;
  onboardingComplete: boolean;
  role?: "member" | "organization" | "business" | "admin" | string;
  requiresLegalConsent?: boolean;
}

export interface LiveAuthSession {
  token: string;
  user: LiveAuthUser;
}

export type LiveRegisterProfileInput = {
  age?: number;
  birthDate?: string;
  photoUrl?: string;
  acceptLegalPolicies?: boolean;
  acceptSensitiveData?: boolean;
};

export type LiveRegistrationResult = {
  session: LiveAuthSession | null;
  requiresEmailConfirmation: boolean;
};

interface AuthMeResponse {
  user: LiveAuthUser & {
    profile?: unknown;
  };
}

function validateSession(payload: LiveAuthSession): LiveAuthSession {
  if (!payload.token || !payload.user?.id) {
    throw new Error("Invalid auth session payload");
  }

  return payload;
}

async function clearRejectedSupabaseSession(account: Awaited<ReturnType<typeof captureSupabaseAccount>>): Promise<void> {
  if (!account.isCurrent()) return;
  const apiScope = await captureApiAuthScope();
  if (!account.isCurrent()) return;
  const signedOut = await signOutSupabase(account.userId, account.isCurrent, "local").catch(() => false);
  if (signedOut && apiScope.token === account.accessToken) await apiScope.clear();
}

async function captureLoginAccount(userId: string, accessToken: string) {
  const account = await captureSupabaseAccount(userId);
  if (account.accessToken !== accessToken) {
    account.dispose();
    throw new Error("Not signed in");
  }
  return account;
}

export async function registerLiveUser(email: string, password: string, displayName: string, gender: "male" | "female" | "non-binary", profile?: LiveRegisterProfileInput): Promise<LiveRegistrationResult> {
  if (!isAcceptableNewPassword(password)) {
    throw new Error("Use at least 12 characters for a new password.");
  }

  if (!profile?.acceptLegalPolicies || !profile.acceptSensitiveData) {
    throw new Error("Current legal policies must be accepted before registration.");
  }

  if (isSupabaseAuthEnabled()) {
    const signup = await signUpWithSupabaseEmail(email, password, {
      displayName,
      gender,
      birthDate: profile?.birthDate,
    });
    const user = signup.user;
    const token = signup.session?.access_token;
    if (!user) {
      throw new Error("Could not start account registration.");
    }
    if (!token) {
      return { session: null, requiresEmailConfirmation: true };
    }

    const account = await captureLoginAccount(user.id, token);
    try {
      account.assertCurrent();
      await setApiAuthToken(account.accessToken);
      account.assertCurrent();
      const session = await finalizeSupabaseEmailRegistration(account, { email, displayName, gender, ...profile });
      account.assertCurrent();
      return { session, requiresEmailConfirmation: false };
    } catch (error) {
      await clearRejectedSupabaseSession(account);
      throw error;
    } finally {
      account.dispose();
    }
  }

  const session = validateSession(await apiClient.post<LiveAuthSession>("/api/auth/register", {
    email,
    password,
    displayName,
    gender,
    age: profile?.age,
    photoUrl: profile?.photoUrl,
    acceptLegalPolicies: profile?.acceptLegalPolicies === true,
  }));
  await setApiAuthToken(session.token);
  return { session, requiresEmailConfirmation: false };
}

async function finalizeSupabaseEmailRegistration(account: Awaited<ReturnType<typeof captureSupabaseAccount>>, profile?: LiveRegisterProfileInput & {
  email?: string;
  displayName?: string;
  gender?: "male" | "female" | "non-binary";
}): Promise<LiveAuthSession> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  account.assertCurrent();
  if (userError || !userData.user) throw userError ?? new Error("Authenticated user is required.");
  if (userData.user.id !== account.userId) throw new Error("Not signed in");
  await fetchSupabaseAuthUser(account.userId);
  account.assertCurrent();
  const client = createAccountSupabaseClient(account.accessToken);

  const metadata = userData.user.user_metadata ?? {};
  const authenticatedEmail = (userData.user.email || "").trim();
  const localProfile = profile?.email?.trim().toLowerCase() === authenticatedEmail.toLowerCase() ? profile : undefined;
  const displayName = localProfile?.displayName?.trim() || (typeof metadata.display_name === "string" ? metadata.display_name.trim() : "");
  const gender = localProfile?.gender ?? (metadata.registration_gender === "male" || metadata.registration_gender === "female" || metadata.registration_gender === "non-binary" ? metadata.registration_gender : undefined);
  const birthDate = localProfile?.birthDate || (typeof metadata.registration_birth_date === "string" ? metadata.registration_birth_date : undefined);
  const birthday = birthDate ?? (localProfile?.age ? new Date(new Date().getFullYear() - localProfile.age, 0, 1).toISOString().slice(0, 10) : null);

  if (metadata.registration_pending === true || localProfile) {
    const { error: profileError } = await client.from("profiles").update({
      email: authenticatedEmail,
      ...(displayName ? { display_name: displayName } : {}),
      ...(gender ? { gender } : {}),
      ...(birthday ? { birthday } : {}),
    }).eq("user_id", userData.user.id);
    account.assertCurrent();
    if (profileError) throw profileError;

    if (localProfile?.acceptLegalPolicies && localProfile.acceptSensitiveData) {
      await acceptCurrentLegalPolicies("email_registration", client);
      account.assertCurrent();
    }

    const { error: metadataError } = await updateSupabaseAuthUser({
      data: {
        display_name: displayName || metadata.display_name || null,
        registration_gender: null,
        registration_birth_date: null,
        registration_pending: null,
      },
    }, account.userId, account.isCurrent);
    if (metadataError) throw metadataError;
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  account.assertCurrent();
  if (sessionError || !sessionData.session) throw sessionError ?? new Error("Authenticated session is required.");
  if (sessionData.session.user.id !== account.userId) throw new Error("Not signed in");
  const authUser = await fetchSupabaseAuthUser(account.userId);
  if (!authUser) throw new Error("Could not load the registered account.");
  return validateSession({ token: sessionData.session.access_token, user: authUser });
}

export async function loginLiveUser(email: string, password: string, pendingRegistration?: LiveRegisterProfileInput & {
  email?: string;
  displayName?: string;
  gender?: "male" | "female" | "non-binary";
}): Promise<LiveAuthSession> {
  if (isSupabaseAuthEnabled()) {
    const signin = await signInWithSupabaseEmail(email, password);
    const token = signin.session?.access_token;
    if (!signin.user || !token) {
      throw new Error("Invalid login response");
    }

    const account = await captureLoginAccount(signin.user.id, token);
    try {
      account.assertCurrent();
      await setApiAuthToken(account.accessToken);
      account.assertCurrent();
      if (signin.user.user_metadata?.registration_pending === true || pendingRegistration) {
        const session = await finalizeSupabaseEmailRegistration(account, pendingRegistration);
        account.assertCurrent();
        return session;
      }
      const authUser = await fetchSupabaseAuthUser(signin.user.id);
      account.assertCurrent();
      if (!authUser) throw new Error("Not signed in");
      return validateSession({
        token,
        user: {
          id: signin.user.id,
          email: signin.user.email ?? email,
          displayName: authUser?.displayName ?? "",
          onboardingComplete: authUser?.onboardingComplete ?? false,
          role: authUser?.role ?? "member",
          requiresLegalConsent: authUser?.requiresLegalConsent ?? true,
        },
      });
    } catch (error) {
      await clearRejectedSupabaseSession(account);
      throw error;
    } finally {
      account.dispose();
    }
  }

  const session = validateSession(await apiClient.post<LiveAuthSession>("/api/auth/login", { email, password }));
  await setApiAuthToken(session.token);
  return session;
}

async function finalizeGoogleSupabaseSession(
  signin: Awaited<ReturnType<typeof signInWithSupabaseGoogleIdToken>>,
  acceptLegalPolicies = false,
): Promise<LiveAuthSession> {
  const token = signin.session?.access_token;
  if (!signin.user || !token) {
    throw new Error("Invalid Google login response");
  }

  const email = signin.user.email ?? "";
  const displayName = typeof signin.user.user_metadata?.display_name === "string"
    ? signin.user.user_metadata.display_name
    : typeof signin.user.user_metadata?.name === "string"
      ? signin.user.user_metadata.name
      : "";

  const account = await captureLoginAccount(signin.user.id, token);
  try {
    account.assertCurrent();
    await setApiAuthToken(account.accessToken);
    account.assertCurrent();
    const client = createAccountSupabaseClient(account.accessToken);
    const { data: existingProfile, error: existingProfileError } = await client
      .from("profiles")
      .select("user_id, status, deleted_at, is_synthetic_user")
      .eq("user_id", signin.user.id)
      .maybeSingle();
    account.assertCurrent();

    if (existingProfileError) {
      throw existingProfileError;
    }
    assertSupabaseProfileCanSignIn(existingProfile);
    if (!existingProfile && !acceptLegalPolicies) {
      throw new Error("No KurdLove account was found. Choose Create account and accept the current policies first.");
    }

    // Provider names must never replace the identity chosen at registration.
    const { error } = existingProfile
      ? await client.from("profiles").update({ email }).eq("user_id", signin.user.id)
      : await client.from("profiles").insert({
          user_id: signin.user.id,
          email,
          display_name: displayName,
          status: "incomplete",
        });
    account.assertCurrent();

    if (error) {
      throw error;
    }

    if (acceptLegalPolicies) {
      await acceptCurrentLegalPolicies("google_registration", client);
      account.assertCurrent();
    }

    const authUser = await fetchSupabaseAuthUser(signin.user.id);
    account.assertCurrent();
    if (!authUser) throw new Error("Not signed in");
    return validateSession({
      token,
      user: {
        id: signin.user.id,
        email,
        displayName: authUser?.displayName ?? displayName,
        onboardingComplete: authUser?.onboardingComplete ?? false,
        role: authUser?.role ?? "member",
        requiresLegalConsent: authUser?.requiresLegalConsent ?? true,
      },
    });
  } catch (error) {
    await clearRejectedSupabaseSession(account);
    throw error;
  } finally {
    account.dispose();
  }
}

export async function loginWithGoogle(idToken: string, acceptLegalPolicies = false, nonce?: string): Promise<LiveAuthSession> {
  if (isSupabaseAuthEnabled()) {
    const signin = await signInWithSupabaseGoogleIdToken(idToken, nonce);
    return finalizeGoogleSupabaseSession(signin, acceptLegalPolicies);
  }

  if (nonce) throw new Error("Google sign-in is not ready yet.");
  const session = validateSession(await apiClient.post<LiveAuthSession>("/api/auth/google", { idToken }));
  await setApiAuthToken(session.token);
  return session;
}

export async function finishGoogleWebOAuth(url: string, isCurrent: () => boolean): Promise<LiveAuthSession | null> {
  if (!isSupabaseAuthEnabled()) throw new Error("Google sign-in is not ready yet.");
  const result = await completeGoogleWebOAuth(url, isCurrent);
  if (!result) return null;
  return finalizeGoogleSupabaseSession({ user: result.session.user, session: result.session }, result.acceptLegalPolicies);
}

async function finalizeAppleSupabaseSession(
  signin: Awaited<ReturnType<typeof signInWithSupabaseAppleIdToken>>,
  appleDisplayName = "",
  acceptLegalPolicies = false,
): Promise<LiveAuthSession> {
  const token = signin.session?.access_token;
  if (!signin.user || !token) throw new Error("Invalid Apple login response");
  const normalizedAppleName = appleDisplayName.trim();
  const email = signin.user.email ?? "";

  const account = await captureLoginAccount(signin.user.id, token);
  try {
    account.assertCurrent();
    await setApiAuthToken(account.accessToken);
    account.assertCurrent();
    const client = createAccountSupabaseClient(account.accessToken);
    if (normalizedAppleName) {
      const { error: metadataError } = await updateSupabaseAuthUser({
        data: { display_name: normalizedAppleName, full_name: normalizedAppleName },
      }, account.userId, account.isCurrent);
      if (metadataError) throw metadataError;
    }

    const { data: existingProfile, error: existingProfileError } = await client
      .from("profiles")
      .select("user_id, status, deleted_at, is_synthetic_user, display_name")
      .eq("user_id", signin.user.id)
      .maybeSingle();
    account.assertCurrent();

    if (existingProfileError) throw existingProfileError;
    assertSupabaseProfileCanSignIn(existingProfile);
    if (!existingProfile && !acceptLegalPolicies) {
      throw new Error("No KurdLove account was found. Choose Create account and accept the current policies first.");
    }

    const metadataName = typeof signin.user.user_metadata?.display_name === "string"
      ? signin.user.user_metadata.display_name
      : typeof signin.user.user_metadata?.full_name === "string"
        ? signin.user.user_metadata.full_name
        : "";
    const existingName = typeof existingProfile?.display_name === "string" ? existingProfile.display_name : "";
    const displayName = normalizedAppleName || existingName || metadataName;
    const { error: profileError } = existingProfile
      ? await client.from("profiles").update({ email }).eq("user_id", signin.user.id)
      : await client.from("profiles").insert({
          user_id: signin.user.id,
          email,
          display_name: displayName.trim(),
          status: "incomplete",
        });
    account.assertCurrent();
    if (profileError) throw profileError;

    if (acceptLegalPolicies) {
      await acceptCurrentLegalPolicies("apple_registration", client);
      account.assertCurrent();
    }

    const authUser = await fetchSupabaseAuthUser(signin.user.id);
    account.assertCurrent();
    if (!authUser) throw new Error("Not signed in");
    return validateSession({
      token,
      user: {
        id: signin.user.id,
        email,
        displayName: authUser?.displayName ?? displayName,
        onboardingComplete: authUser?.onboardingComplete ?? false,
        role: authUser?.role ?? "member",
        requiresLegalConsent: authUser?.requiresLegalConsent ?? true,
      },
    });
  } catch (error) {
    await clearRejectedSupabaseSession(account);
    throw error;
  } finally {
    account.dispose();
  }
}

export async function loginWithApple(idToken: string, nonce: string, appleDisplayName = "", acceptLegalPolicies = false): Promise<LiveAuthSession> {
  if (!isSupabaseAuthEnabled()) {
    throw new Error("Apple sign-in requires Supabase authentication.");
  }
  const signin = await signInWithSupabaseAppleIdToken(idToken, nonce);
  return finalizeAppleSupabaseSession(signin, appleDisplayName, acceptLegalPolicies);
}

export async function startAppleWebOAuth(isRegistration: boolean): Promise<void> {
  if (!isSupabaseAuthEnabled()) throw new Error("Apple sign-in requires Supabase authentication.");
  await startSupabaseAppleOAuth(isRegistration);
}

export async function finishAppleWebOAuth(url: string, acceptLegalPolicies = false): Promise<LiveAuthSession | null> {
  if (!isSupabaseAuthEnabled()) throw new Error("Apple sign-in requires Supabase authentication.");
  const session = await completeSupabaseAppleOAuth(url);
  if (!session) return null;
  return finalizeAppleSupabaseSession({ user: session.user, session }, "", acceptLegalPolicies);
}

export async function fetchLiveAuthUser(): Promise<AuthMeResponse["user"]> {
  if (isSupabaseAuthEnabled()) {
    const authUser = await fetchSupabaseAuthUser();
    if (!authUser) throw new Error("Not signed in");
    return authUser;
  }

  const payload = await apiClient.get<AuthMeResponse>("/api/auth/me");
  if (!payload.user?.id) {
    throw new Error("Invalid auth user payload");
  }

  return payload.user;
}

export async function logoutLiveUser(expectedUserId: string, isCurrent = () => true): Promise<boolean> {
  if (!expectedUserId || !isCurrent()) return false;
  const apiScope = await captureApiAuthScope();
  if (!isCurrent()) return false;
  if (isSupabaseAuthEnabled()) {
    const account = await captureSupabaseAccount(expectedUserId);
    try {
      const current = () => isCurrent() && account.isCurrent();
      if (!current()) return false;
      await disconnectNativePurchases(expectedUserId, current).catch(() => undefined);
      if (!current()) return false;
      const signedOut = await signOutSupabase(expectedUserId, current);
      if (signedOut && apiScope.token === account.accessToken) await apiScope.clear();
      return signedOut;
    } finally {
      account.dispose();
    }
  }
  if (!apiScope.token || !apiScope.isCurrent() || !isCurrent()) return false;
  const payload = await requestJson<AuthMeResponse>("/api/auth/me", { headers: { Authorization: `Bearer ${apiScope.token}` } });
  if (payload.user?.id !== expectedUserId || !isCurrent() || !apiScope.isCurrent()) return false;
  await disconnectNativePurchases(expectedUserId, () => isCurrent() && apiScope.isCurrent()).catch(() => undefined);
  if (!isCurrent() || !apiScope.isCurrent()) return false;
  await apiScope.clear();
  return true;
}

async function finishLocalRecoveryCleanup(...operations: Promise<void>[]): Promise<void> {
  // A stalled device store must not hold an accepted deletion's sign-out open.
  // Cleanup keeps its own durable/in-memory retry state after this wait expires.
  await new Promise<void>(resolve => {
    const timeout = setTimeout(resolve, 5000);
    void observeLocalRecoveryCleanup(operations).then(() => { clearTimeout(timeout); resolve(); });
  });
}

export async function deleteLiveAccount(expectedUserId: string, isCurrent: () => boolean) {
  if (!expectedUserId || !isCurrent()) throw new Error("Not signed in");
  const removeEventRecovery = captureLocalEventRecoveryDeletion(expectedUserId);
  const removeChatDrafts = captureChatDraftDeletion(expectedUserId);
  const removeMessageOutbox = captureMessageOutboxDeletion(expectedUserId);
  const removeOnboardingDraft = captureOnboardingDraftDeletion(expectedUserId);
  const apiScope = await captureApiAuthScope();
  if (!isCurrent()) throw new Error("Not signed in");
  if (isSupabaseAuthEnabled()) {
    const account = await captureSupabaseAccount(expectedUserId);
    try {
      if (!isCurrent()) throw new Error("Not signed in");
      account.assertCurrent();
      const removeStoryRecovery = captureStoryRecoveryDeletion(expectedUserId);
      const removeCameraInterruption = captureCameraInterruptionDeletion(expectedUserId);
      const removeLiveEventRecovery = captureLiveEventRecoveryDeletion(expectedUserId);
      const removeLiveServiceRecovery = captureLiveServiceRecoveryDeletion(expectedUserId);
      const removeServiceMediaEditRecovery = captureServiceMediaEditRecoveryDeletion(expectedUserId);
      const removeReportRecovery = captureReportRecoveryDeletion(expectedUserId);
      const removeVerificationRecovery = captureVerificationRecoveryDeletion(expectedUserId);
      const { data: payload, error } = await supabase.functions.invoke<{ data?: {
        deleted?: unknown; requestId?: unknown; status?: unknown;
        requestedAt?: unknown; scheduledFor?: unknown; authSessionRevoked?: unknown;
      } }>("delete-account-soft", {
        method: "POST",
        headers: { Authorization: `Bearer ${account.accessToken}` },
      });
      if (error) throw error;
      const receipt = payload?.data;
      // This RPC confirms a queued deletion, not immediate erasure of all records.
      const requestedAt = typeof receipt?.requestedAt === "string" ? Date.parse(receipt.requestedAt) : NaN;
      const scheduledFor = typeof receipt?.scheduledFor === "string" ? Date.parse(receipt.scheduledFor) : NaN;
      if (receipt?.deleted !== true
        || typeof receipt.requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(receipt.requestId)
        || (receipt.status !== "requested" && receipt.status !== "completed")
        || !Number.isFinite(requestedAt) || !Number.isFinite(scheduledFor) || scheduledFor < requestedAt
        || typeof receipt.authSessionRevoked !== "boolean") {
        throw new Error("Profile was not found or cannot be deleted.");
      }
      // Local cleanup failure must not undo or misreport an accepted server deletion.
      await finishLocalRecoveryCleanup(removeEventRecovery(), removeLiveEventRecovery(), removeLiveServiceRecovery(), removeServiceMediaEditRecovery(), removeReportRecovery(), removeStoryRecovery(), removeCameraInterruption(), removeVerificationRecovery(), removeChatDrafts(), removeMessageOutbox(), removeOnboardingDraft());
      if (!isCurrent() || !account.isCurrent()) return false;
      await account.checkCurrent();
      if (!isCurrent()) return false;
      await disconnectNativePurchases(expectedUserId, () => isCurrent() && account.isCurrent()).catch(() => undefined);
      if (!isCurrent() || !account.isCurrent()) return false;
      await account.checkCurrent();
      if (!isCurrent()) return false;
      const signedOut = await signOutSupabase(expectedUserId, () => isCurrent() && account.isCurrent());
      // Auth listeners may already have adopted a different session during sign-out.
      if (signedOut && apiScope.token === account.accessToken) await apiScope.clear();
    } finally {
      account.dispose();
    }
    return isCurrent();
  }

  if (!apiScope.token || !apiScope.isCurrent()) throw new Error("Not signed in");
  const headers = { Authorization: `Bearer ${apiScope.token}` };
  const authenticated = await requestJson<AuthMeResponse>("/api/auth/me", { headers });
  if (authenticated.user?.id !== expectedUserId || !isCurrent() || !apiScope.isCurrent()) throw new Error("Not signed in");
  const payload = await requestJson<{ data?: { deleted?: unknown; userId?: unknown } }>("/api/account", { method: "DELETE", headers });
  if (payload?.data?.deleted !== true || payload.data.userId !== expectedUserId) {
    throw new Error("Invalid account deletion response");
  }

  await finishLocalRecoveryCleanup(removeEventRecovery(), removeChatDrafts(), removeMessageOutbox(), removeOnboardingDraft());
  if (!isCurrent() || !apiScope.isCurrent()) return false;
  await apiScope.clear();
  return isCurrent();
}
