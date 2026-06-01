import { apiClient } from "@/lib/api/client";
import { setApiAuthToken } from "@/lib/api/client";

export interface LiveAuthUser {
  id: string;
  email: string;
  displayName: string;
  onboardingComplete: boolean;
  role?: "member" | "organization" | "business" | "admin" | string;
}

export interface LiveAuthSession {
  token: string;
  user: LiveAuthUser;
}

export type LiveRegisterProfileInput = {
  age?: number;
  photoUrl?: string;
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

export async function registerLiveUser(email: string, password: string, displayName: string, gender: "male" | "female" | "non-binary", profile?: LiveRegisterProfileInput): Promise<LiveAuthSession> {
  const session = validateSession(await apiClient.post<LiveAuthSession>("/api/auth/register", {
    email,
    password,
    displayName,
    gender,
    age: profile?.age,
    photoUrl: profile?.photoUrl,
  }));
  await setApiAuthToken(session.token);
  return session;
}

export async function loginLiveUser(email: string, password: string): Promise<LiveAuthSession> {
  const session = validateSession(await apiClient.post<LiveAuthSession>("/api/auth/login", { email, password }));
  await setApiAuthToken(session.token);
  return session;
}

export async function fetchLiveAuthUser(): Promise<AuthMeResponse["user"]> {
  const payload = await apiClient.get<AuthMeResponse>("/api/auth/me");
  if (!payload.user?.id) {
    throw new Error("Invalid auth user payload");
  }

  return payload.user;
}

export async function logoutLiveUser() {
  await setApiAuthToken(null);
}

export async function deleteLiveAccount() {
  const payload = await apiClient.delete<{ data?: { deleted?: boolean } }>("/api/account");
  if (!payload.data?.deleted) {
    throw new Error("Invalid account deletion response");
  }

  await setApiAuthToken(null);
}
