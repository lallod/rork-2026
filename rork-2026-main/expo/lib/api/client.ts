import Constants from "expo-constants";

const API_TIMEOUT_MS = 12_000;

export function getApiBaseUrl(): string | null {
  const envBaseUrl = process.env.EXPO_PUBLIC_RORK_API_BASE_URL ?? null;
  const extraBaseUrl = (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ?? null;
  const baseUrl = envBaseUrl ?? extraBaseUrl;

  if (!baseUrl) {
    console.log("[ApiClient] Missing EXPO_PUBLIC_RORK_API_BASE_URL. Falling back to demo data.");
    return null;
  }

  return baseUrl.replace(/\/$/, "");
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
  console.log("[ApiClient] request start", { method: options.method ?? "GET", url });

  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Request failed (${response.status})`);
    }

    const data = (await response.json()) as T;
    console.log("[ApiClient] request success", { url });
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export const apiClient = {
  get: <T>(endpoint: string) => requestJson<T>(endpoint),
  post: <T>(endpoint: string, body: unknown) => requestJson<T>(endpoint, { method: "POST", body: JSON.stringify(body) }),
  patch: <T>(endpoint: string, body: unknown) => requestJson<T>(endpoint, { method: "PATCH", body: JSON.stringify(body) }),
  delete: <T>(endpoint: string) => requestJson<T>(endpoint, { method: "DELETE" }),
};
