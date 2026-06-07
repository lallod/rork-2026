import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { notifyAuthSessionExpired } from "@/lib/api/authSessionEvents";

const API_TIMEOUT_MS = 12_000;
const AUTH_TOKEN_STORAGE_KEY = "kurdlove.authToken";

type ApiQueryValue = string | number | boolean | null | undefined;

let inMemoryAuthToken: string | null = null;
let inMemoryAccessRole: string | null = null;

export interface StoredApiAuthUser {
  id: string;
  role?: string | null;
}

async function canUseSecureStore() {
  if (Platform.OS === "web") {
    return false;
  }

  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

export function setApiAccessRole(role: string | null) {
  inMemoryAccessRole = role;
}

export async function setApiAuthToken(token: string | null) {
  inMemoryAuthToken = token;
  const useSecureStore = await canUseSecureStore();

  if (token) {
    if (useSecureStore) {
      await SecureStore.setItemAsync(AUTH_TOKEN_STORAGE_KEY, token);
      await AsyncStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      return;
    }

    await AsyncStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    return;
  }

  if (useSecureStore) {
    await SecureStore.deleteItemAsync(AUTH_TOKEN_STORAGE_KEY);
  }
  await AsyncStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
}

export async function getApiAuthToken(): Promise<string | null> {
  if (inMemoryAuthToken) {
    return inMemoryAuthToken;
  }

  if (await canUseSecureStore()) {
    inMemoryAuthToken = await SecureStore.getItemAsync(AUTH_TOKEN_STORAGE_KEY);
    if (inMemoryAuthToken) {
      return inMemoryAuthToken;
    }

    const legacyToken = await AsyncStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    if (legacyToken) {
      inMemoryAuthToken = legacyToken;
      await SecureStore.setItemAsync(AUTH_TOKEN_STORAGE_KEY, legacyToken);
      await AsyncStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      return inMemoryAuthToken;
    }

    return null;
  }

  inMemoryAuthToken = await AsyncStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  return inMemoryAuthToken;
}

export function getApiBaseUrl(): string | null {
  const envBaseUrl = process.env.EXPO_PUBLIC_RORK_API_BASE_URL ?? null;
  const extraBaseUrl = (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ?? null;
  const baseUrl = (envBaseUrl ?? extraBaseUrl)?.trim();

  if (!baseUrl) {
    return null;
  }

  try {
    const url = new URL(baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("unsupported protocol");
    }
  } catch {
    throw new Error("API base URL must be a valid http:// or https:// URL");
  }

  return baseUrl.replace(/\/$/, "").replace(/\/api$/, "");
}

export function withApiQuery(endpoint: string, params: object) {
  const queryParams = new URLSearchParams();
  (Object.entries(params) as [string, ApiQueryValue][]).forEach(([key, value]) => {
    if (value === null || value === undefined) {
      return;
    }

    const normalizedValue = String(value).trim();
    if (!normalizedValue) {
      return;
    }

    queryParams.set(key, normalizedValue);
  });

  const query = queryParams.toString();
  if (!query) {
    return endpoint;
  }

  return `${endpoint}${endpoint.includes("?") ? "&" : "?"}${query}`;
}

interface ApiRequestOptions extends RequestInit {
  timeoutMs?: number;
}

export async function requestJson<T>(endpoint: string, options: ApiRequestOptions = {}): Promise<T> {
  const baseUrl = getApiBaseUrl();

  if (!baseUrl) {
    throw new Error("API base URL is not configured");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, options.timeoutMs ?? API_TIMEOUT_MS);

  const url = `${baseUrl}${endpoint}`;

  try {
    const authToken = await getApiAuthToken();
    const previewRole = process.env.NODE_ENV !== "production" ? inMemoryAccessRole?.toLowerCase() : null;
    const headers = new Headers({ "Content-Type": "application/json" });
    if (authToken) {
      headers.set("Authorization", `Bearer ${authToken}`);
    }
    if (previewRole === "admin" || previewRole === "super_admin") {
      headers.set("X-KurdLove-Preview-Role", previewRole);
    }
    new Headers(options.headers).forEach((value, key) => {
      headers.set(key, value);
    });

    const response = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });

    if (!response.ok) {
      if (response.status === 401 && authToken) {
        await setApiAuthToken(null);
        notifyAuthSessionExpired();
      }

      let message = `Request failed (${response.status})`;
      try {
        const errorPayload = await response.json() as { message?: unknown };
        if (typeof errorPayload.message === "string" && errorPayload.message.trim()) {
          message = errorPayload.message;
        }
      } catch {
        // Keep the status-based fallback when the response is not JSON.
      }
      throw new Error(message);
    }

    const data = (await response.json()) as T;
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchStoredApiAuthUser(): Promise<StoredApiAuthUser | null> {
  const authToken = await getApiAuthToken();
  if (!authToken) {
    return null;
  }

  if (authToken.split(".").length !== 3) {
    await setApiAuthToken(null);
    return null;
  }

  try {
    const payload = await requestJson<{ user: StoredApiAuthUser }>("/api/auth/me", { timeoutMs: 4_000 });
    return typeof payload.user?.id === "string" ? payload.user : null;
  } catch {
    return null;
  }
}

export async function validateStoredApiAuthToken(): Promise<boolean> {
  return Boolean(await fetchStoredApiAuthUser());
}

export const apiClient = {
  get: <T>(endpoint: string) => requestJson<T>(endpoint),
  post: <T>(endpoint: string, body: unknown) => requestJson<T>(endpoint, { method: "POST", body: JSON.stringify(body) }),
  patch: <T>(endpoint: string, body: unknown) => requestJson<T>(endpoint, { method: "PATCH", body: JSON.stringify(body) }),
  delete: <T>(endpoint: string) => requestJson<T>(endpoint, { method: "DELETE" }),
};
