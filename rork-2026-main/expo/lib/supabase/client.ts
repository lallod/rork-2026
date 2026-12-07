import { createClient } from "@supabase/supabase-js";
import { Platform } from "react-native";
import { authStorage } from "./authStorage";

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
const authProvider = process.env.EXPO_PUBLIC_AUTH_PROVIDER?.trim().toLowerCase();

function getSupabaseConfig() {
  return supabaseUrl && supabaseAnonKey
    ? { url: supabaseUrl, anonKey: supabaseAnonKey }
    : null;
}

export function hasSupabaseConfig() {
  return Boolean(getSupabaseConfig());
}

export function postMediaEndpoint(postId: string, assetId: string): string {
  const config = getSupabaseConfig();
  if (!config) throw new Error("Media preview unavailable");
  return `${config.url.replace(/\/$/, "")}/functions/v1/resolve-post-media?postId=${encodeURIComponent(postId)}&assetId=${encodeURIComponent(assetId)}`;
}

export function isSupabaseAuthEnabled() {
  return hasSupabaseConfig() && authProvider === "supabase";
}

function createMissingSupabaseClient() {
  return new Proxy({}, {
    get() {
      throw new Error("Supabase env is not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.");
    },
  }) as ReturnType<typeof createClient>;
}

const supabaseConfig = getSupabaseConfig();

// The recovery screen owns this callback; SDK auto-detection would erase it first.
export const isSupabasePasswordRecoveryPage = Platform.OS === "web"
  && typeof window !== "undefined"
  && new URLSearchParams(window.location.search).get("mode") === "recovery";

export function createAccountSupabaseClient(accessToken: string, signal?: AbortSignal) {
  if (!supabaseConfig || !accessToken) throw new Error("Not signed in");
  // A multi-step write must not adopt a different account's live session.
  return createClient(supabaseConfig.url, supabaseConfig.anonKey, {
    accessToken: async () => accessToken,
    ...(signal ? { global: { fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const controller = new AbortController();
      const requestSignal = init?.signal;
      const abort = () => controller.abort();
      signal.addEventListener("abort", abort, { once: true });
      requestSignal?.addEventListener("abort", abort, { once: true });
      try {
        if (signal.aborted || requestSignal?.aborted) {
          const error = new Error("Request aborted");
          error.name = "AbortError";
          throw error;
        }
        return await fetch(input, { ...init, signal: controller.signal });
      } finally {
        signal.removeEventListener("abort", abort);
        requestSignal?.removeEventListener("abort", abort);
      }
    } } } : {}),
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function verifySupabaseAccessToken(accessToken: string) {
  if (!supabaseConfig || !accessToken) throw new Error("Not signed in");
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("Account verification timed out"));
    }, 10000);
  });
  try {
    // Explicit-token verification must not hold the shared session lock offline.
    const verifier = createClient(supabaseConfig.url, supabaseConfig.anonKey, {
      global: { fetch: (input, init) => fetch(input, { ...init, signal: controller.signal }) },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    return await Promise.race([verifier.auth.getUser(accessToken), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export const supabase = supabaseConfig ? createClient(supabaseConfig.url, supabaseConfig.anonKey, {
  auth: {
    autoRefreshToken: true,
    detectSessionInUrl: Platform.OS === "web" && !isSupabasePasswordRecoveryPage,
    persistSession: !isSupabasePasswordRecoveryPage,
    storage: authStorage,
  },
}) : createMissingSupabaseClient();
