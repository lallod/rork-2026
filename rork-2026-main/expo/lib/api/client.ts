import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { notifyAuthSessionExpired } from "@/lib/api/authSessionEvents";
import { normalizeApiBaseUrl, resolveApiAuthStorageScope } from "@/lib/api/authStorageScope";

const API_TIMEOUT_MS = 12_000;
const AUTH_REMOVED = JSON.stringify({ version: 1, removed: true });
const nativeKeyOptions = {
  keychainService: "kurdlove.api.auth.v2",
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
const authStorageScope = readAuthStorageScope();
let authEnvironmentInvalidated = false;
let authStorageNames: Promise<{ token: string; removal: string }> | null = null;

type ApiQueryValue = string | number | boolean | null | undefined;

let inMemoryAuthToken: string | null = null;
let authTokenLoaded = false;
let authTokenRevision = 0;
let authTokenPersistence: Promise<void> = Promise.resolve();
let pendingNativeAuthRemoval = false;

export interface StoredApiAuthUser {
  id: string;
  email?: string;
  displayName?: string;
  onboardingComplete?: boolean;
  role?: string | null;
}

async function canUseSecureStore() {
  if (Platform.OS === "web") {
    return false;
  }

  try {
    if (await SecureStore.isAvailableAsync()) return true;
  } catch {
    // Native availability errors must not enable plaintext token persistence.
  }
  throw secureStorageError();
}

const secureStorageError = () => new Error("Could not access secure sign-in storage. Please try again.");

function readAuthStorageScope() {
  try {
    return resolveApiAuthStorageScope({
      provider: process.env.EXPO_PUBLIC_AUTH_PROVIDER,
      supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL,
      supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
      apiBaseUrl: getApiBaseUrl(),
    });
  } catch { return null; }
}

function isAuthEnvironmentCurrent() {
  if (authEnvironmentInvalidated || !authStorageScope) return false;
  if (readAuthStorageScope()?.identity !== authStorageScope.identity) authEnvironmentInvalidated = true;
  return !authEnvironmentInvalidated;
}

function assertAuthEnvironment() {
  if (!isAuthEnvironmentCurrent()) throw secureStorageError();
}

function currentAuthToken() {
  assertAuthEnvironment();
  return inMemoryAuthToken;
}

async function storageNames() {
  assertAuthEnvironment();
  if (!authStorageNames) {
    authStorageNames = digestStringAsync(CryptoDigestAlgorithm.SHA256, authStorageScope!.identity).then(hash => {
      if (!/^[a-f0-9]{64}$/.test(hash)) throw secureStorageError();
      const prefix = `kurdlove.api.auth.v2.${hash}`;
      return { token: `${prefix}.token`, removal: `${prefix}.removal` };
    }).catch(() => { authStorageNames = null; throw secureStorageError(); });
  }
  const names = await authStorageNames;
  assertAuthEnvironment();
  return names;
}

async function readNativeRemoval(): Promise<boolean> {
  const marker = await AsyncStorage.getItem((await storageNames()).removal);
  if (marker === null) return false;
  if (marker !== AUTH_REMOVED) throw secureStorageError();
  return true;
}

function persistAuthChange<T>(run: () => Promise<T>): Promise<T> {
  const operation = authTokenPersistence.then(run);
  authTokenPersistence = operation.then(() => undefined, () => undefined);
  return operation;
}

async function removeNativeToken() {
  const names = await storageNames();
  await canUseSecureStore();
  await SecureStore.deleteItemAsync(names.token, nativeKeyOptions);
  await AsyncStorage.removeItem(names.token);
}

async function persistNativeRemoval() {
  await readNativeRemoval();
  // Keep this non-secret barrier until a subsequent login is safely stored.
  await AsyncStorage.setItem((await storageNames()).removal, AUTH_REMOVED);
  if (!await readNativeRemoval()) throw secureStorageError();
  await removeNativeToken();
}

export async function setApiAuthToken(token: string | null) {
  assertAuthEnvironment();
  inMemoryAuthToken = token;
  authTokenLoaded = true;
  pendingNativeAuthRemoval = !token && Platform.OS !== "web";
  const revision = ++authTokenRevision;
  // Storage can finish out of order during sign-out, sign-in, and token refresh.
  const write = persistAuthChange(async () => {
    const names = await storageNames();
    if (!token && Platform.OS !== "web") {
      await persistNativeRemoval();
      return;
    }
    const useSecureStore = await canUseSecureStore();

    if (token) {
      if (useSecureStore) {
        const removed = await readNativeRemoval();
        await SecureStore.setItemAsync(names.token, token, nativeKeyOptions);
        if (removed && await SecureStore.getItemAsync(names.token, nativeKeyOptions) !== token) throw secureStorageError();
        await AsyncStorage.removeItem(names.token);
        if (removed) {
          await AsyncStorage.removeItem(names.removal);
          if (await readNativeRemoval()) throw secureStorageError();
        }
        return;
      }

      await AsyncStorage.setItem(names.token, token);
      return;
    }

    await AsyncStorage.removeItem(names.token);
  });
  try {
    await write;
    assertAuthEnvironment();
    if (authTokenRevision === revision) pendingNativeAuthRemoval = false;
  }
  catch {
    if (authTokenRevision === revision) {
      inMemoryAuthToken = null;
      authTokenLoaded = true;
      authTokenRevision += 1;
    }
    throw secureStorageError();
  }
}

export async function getApiAuthToken(): Promise<string | null> {
  assertAuthEnvironment();
  if (authTokenLoaded) {
    if (pendingNativeAuthRemoval) {
      const revision = authTokenRevision;
      try {
        await persistAuthChange(async () => {
          if (revision !== authTokenRevision || !pendingNativeAuthRemoval) return;
          await persistNativeRemoval();
        });
        assertAuthEnvironment();
        if (revision === authTokenRevision && pendingNativeAuthRemoval) {
          pendingNativeAuthRemoval = false;
          notifyAuthSessionExpired();
        }
      } catch {
        assertAuthEnvironment();
        if (revision === authTokenRevision) throw secureStorageError();
      }
    }
    return currentAuthToken();
  }

  const revision = authTokenRevision;
  try {
    const names = await storageNames();
    if (Platform.OS !== "web") {
      const removed = await readNativeRemoval();
      if (revision !== authTokenRevision) return currentAuthToken();
      if (removed) {
        // Recovery shares the write queue so it cannot erase a newer login.
        await persistAuthChange(async () => {
          if (revision !== authTokenRevision) return;
          if (!await readNativeRemoval()) throw secureStorageError();
          if (revision !== authTokenRevision) return;
          await removeNativeToken();
        });
        assertAuthEnvironment();
        if (revision !== authTokenRevision) return currentAuthToken();
        inMemoryAuthToken = null;
        authTokenLoaded = true;
        return null;
      }
    }
    const useSecureStore = await canUseSecureStore();
    // Unbound legacy credentials are never read, reassigned, sent or deleted here.
    const storedToken = useSecureStore
      ? await SecureStore.getItemAsync(names.token, nativeKeyOptions)
      : await AsyncStorage.getItem(names.token);
    assertAuthEnvironment();
    if (revision !== authTokenRevision) return currentAuthToken();

    inMemoryAuthToken = storedToken;
    authTokenLoaded = true;
    return currentAuthToken();
  } catch {
    assertAuthEnvironment();
    if (revision !== authTokenRevision) return currentAuthToken();
    throw secureStorageError();
  }
}

export async function captureApiAuthScope() {
  await getApiAuthToken();
  assertAuthEnvironment();
  const revision = authTokenRevision;
  const token = inMemoryAuthToken;
  return {
    token,
    isCurrent: () => isAuthEnvironmentCurrent() && revision === authTokenRevision && token === inMemoryAuthToken,
    async clear() {
      if (!isAuthEnvironmentCurrent() || revision !== authTokenRevision || token !== inMemoryAuthToken) return;
      const clearing = setApiAuthToken(null);
      const clearedRevision = authTokenRevision;
      await clearing;
      if (clearedRevision === authTokenRevision && inMemoryAuthToken === null) notifyAuthSessionExpired();
    },
  };
}

export function getApiBaseUrl(): string | null {
  const envBaseUrl = process.env.EXPO_PUBLIC_API_URL ?? process.env.EXPO_PUBLIC_RORK_API_BASE_URL ?? null;
  const extraBaseUrl = (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ?? null;
  const baseUrl = (envBaseUrl ?? extraBaseUrl)?.trim();

  if (!baseUrl) {
    return null;
  }

  try {
    return normalizeApiBaseUrl(baseUrl);
  } catch {
    throw new Error("API base URL must be a valid http:// or https:// URL");
  }
}

function getResponseContentType(response: Response) {
  return response.headers.get("content-type")?.toLowerCase() ?? "";
}

function isProbablyJson(text: string) {
  const trimmed = text.trim();
  return trimmed.startsWith("{") || trimmed.startsWith("[");
}

function buildNonJsonResponseError(response: Response, text: string) {
  const preview = text.trim().slice(0, 80);
  if (/^<!doctype html/i.test(preview) || /^<html/i.test(preview)) {
    return new Error(`API returned HTML instead of JSON (${response.status}). Check EXPO_PUBLIC_API_URL / EXPO_PUBLIC_RORK_API_BASE_URL and make sure it points to the API origin, not the Expo web preview.`);
  }

  return new Error(`API returned a non-JSON response (${response.status})${preview ? `: ${preview}` : ""}`);
}

function parseJsonResponse<T>(response: Response, text: string): T {
  const contentType = getResponseContentType(response);
  if (!contentType.includes("application/json") && !isProbablyJson(text)) {
    throw buildNonJsonResponseError(response, text);
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`API returned invalid JSON (${response.status})`);
  }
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
    await getApiAuthToken();
    const authToken = inMemoryAuthToken;
    const requestAuthRevision = authTokenRevision;
    const headers = new Headers({ "Content-Type": "application/json" });
    if (authToken) {
      headers.set("Authorization", `Bearer ${authToken}`);
    }
    new Headers(options.headers).forEach((value, key) => {
      headers.set(key, value);
    });

    assertAuthEnvironment();
    if (baseUrl !== authStorageScope!.apiBaseUrl) throw secureStorageError();
    const response = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });

    const responseText = await response.text();
    assertAuthEnvironment();

    if (!response.ok) {
      if (response.status === 401 && authToken
        && headers.get("Authorization") === `Bearer ${authToken}`
        && requestAuthRevision === authTokenRevision && authToken === inMemoryAuthToken) {
        const clearing = setApiAuthToken(null);
        const clearedRevision = authTokenRevision;
        await clearing;
        if (clearedRevision === authTokenRevision && inMemoryAuthToken === null) {
          notifyAuthSessionExpired();
        }
      }

      let message = `Request failed (${response.status})`;
      try {
        const errorPayload = parseJsonResponse<{ message?: unknown }>(response, responseText);
        if (typeof errorPayload.message === "string" && errorPayload.message.trim()) {
          message = errorPayload.message;
        }
      } catch {
        // Keep the status-based fallback when the response is not JSON.
      }
      throw new Error(message);
    }

    return parseJsonResponse<T>(response, responseText);
  } finally {
    clearTimeout(timeout);
  }
}

export async function requestPublicJsonUrl<T>(url: string, options: ApiRequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, options.timeoutMs ?? API_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Request failed (${response.status})`);
    }

    return (await response.json()) as T;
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
