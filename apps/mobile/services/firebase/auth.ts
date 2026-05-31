import type { AuthUser, ProfileGender } from "@/types";
import { clearAuthToken, setAuthToken } from "@/services/auth-token";
import { getApiBaseUrl } from "@/services/api";
import { ALLOW_DEMO_TOOLS, DEMO_LOGIN_EMAIL } from "@/lib/demo-access";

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

async function requestAuth(path: "/api/auth/login" | "/api/auth/register", body: Record<string, string>) {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    return null;
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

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

function toAuthUser(response: AuthResponse): AuthUser {
  return {
    uid: response.user.id,
    email: response.user.email,
    displayName: response.user.displayName,
    onboardingComplete: response.user.onboardingComplete,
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
  const response = await requestAuth("/api/auth/register", { email, displayName, password, gender });
  if (response) {
    await setAuthToken(response.token);
    return toAuthUser(response);
  }

  if (!ALLOW_DEMO_TOOLS) {
    throw new Error("Authentication service is not configured. Set EXPO_PUBLIC_API_URL before release.");
  }

  await clearAuthToken();
  return {
    uid: "new-user",
    email,
    displayName,
    onboardingComplete: false
  } satisfies AuthUser;
}

export async function signOutUser() {
  await clearAuthToken();
  return true;
}
