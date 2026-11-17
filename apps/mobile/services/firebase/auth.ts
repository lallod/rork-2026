import type { AuthUser, ProfileGender } from "@/types";
import { clearAuthToken, setAuthToken } from "@/services/auth-token";
import { getApiBaseUrl } from "@/services/api";
import { ALLOW_DEMO_TOOLS, ALLOW_E2E_AUTH, DEMO_LOGIN_EMAIL } from "@/lib/demo-access";

const demoUser: AuthUser = {
  uid: "demo-user",
  email: DEMO_LOGIN_EMAIL,
  displayName: "Roshna Amin",
  onboardingComplete: true
};

type AuthResponse = {
  token: string;
  user: {
    id: string;
    email: string;
    displayName: string;
    onboardingComplete: boolean;
  };
};

const AUTH_REQUEST_TIMEOUT_MS = 4_000;

function isReservedTestEmail(email: string) {
  return email.trim().toLowerCase().endsWith(".test");
}

async function requestAuth(path: "/api/auth/login" | "/api/auth/register", body: Record<string, string>) {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    return null;
  }

  let response: Response;
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, AUTH_REQUEST_TIMEOUT_MS);

  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
  } catch (error) {
    if (ALLOW_DEMO_TOOLS) {
      return null;
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    let message = path === "/api/auth/login" ? "Invalid email or password" : "Could not create account";
    try {
      const payload = (await response.json()) as { message?: string };
      message = payload.message ?? message;
    } catch {
      // Keep the user-facing fallback when the API returns an empty error body.
    }

    throw new Error(message);
  }

  return (await response.json()) as AuthResponse;
}

function toAuthUser(response: AuthResponse, gender?: ProfileGender): AuthUser {
  return {
    uid: response.user.id,
    email: response.user.email,
    displayName: response.user.displayName,
    onboardingComplete: response.user.onboardingComplete,
    ...(gender ? { gender } : {}),
    token: response.token
  };
}

export async function signInWithEmail(email: string, password: string) {
  const response = await requestAuth("/api/auth/login", { email, password });
  if (response) {
    await setAuthToken(response.token);
    return toAuthUser(response);
  }

  if (!ALLOW_DEMO_TOOLS) {
    throw new Error("Authentication service is not configured. Set EXPO_PUBLIC_API_URL before release.");
  }

  await clearAuthToken();
  return {
    ...demoUser,
    email
  };
}

export async function signUpWithEmail(email: string, displayName: string, password: string, gender: ProfileGender) {
  if ((ALLOW_DEMO_TOOLS || ALLOW_E2E_AUTH) && isReservedTestEmail(email)) {
    await clearAuthToken();
    return {
      uid: `new-user-${Date.now()}`,
      email,
      displayName,
      onboardingComplete: false,
      gender
    } satisfies AuthUser;
  }

  const response = await requestAuth("/api/auth/register", { email, displayName, password, gender });
  if (response) {
    await setAuthToken(response.token);
    return toAuthUser(response, gender);
  }

  if (!ALLOW_DEMO_TOOLS) {
    throw new Error("Authentication service is not configured. Set EXPO_PUBLIC_API_URL before release.");
  }

  await clearAuthToken();
  return {
    uid: "new-user",
    email,
    displayName,
    onboardingComplete: false,
    gender
  } satisfies AuthUser;
}

export async function signOutUser() {
  await clearAuthToken();
  return true;
}
