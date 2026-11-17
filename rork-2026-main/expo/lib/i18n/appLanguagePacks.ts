import buildIdentity from "./language-pack-build.generated.json";
import { bindLanguagePackVisibility, createAppLanguagePackRuntime, type LanguagePackBuildIdentity } from "./languagePackRuntime";
import { PINNED_LANGUAGE_RELEASE } from "./languagePackRelease";

const runtime = createAppLanguagePackRuntime(buildIdentity as LanguagePackBuildIdentity,
  PINNED_LANGUAGE_RELEASE, { name: process.env.EXPO_PUBLIC_APP_ENV, projectOrigin: process.env.EXPO_PUBLIC_SUPABASE_URL }, {
    sha256: async raw => {
      const crypto = await import("expo-crypto");
      return crypto.digestStringAsync(crypto.CryptoDigestAlgorithm.SHA256, raw);
    },
    createLoader: async (build, release, signal) => {
      const { createDeviceLanguagePackLoader } = await import("./languagePackDevice");
      if (signal?.aborted) throw new Error("CANCELLED");
      return createDeviceLanguagePackLoader(build, release, signal);
    },
    reconcileCache: async (build, release, signal) => {
      const { reconcileDeviceLanguagePackCache } = await import("./languagePackDevice");
      if (!signal.aborted) await reconcileDeviceLanguagePackCache(build, release, signal);
    },
    readAuthority: async (build, signal) => {
      const crypto = await import("expo-crypto");
      const { fetch } = await import("expo/fetch");
      const { readLanguageAuthority } = await import("./languageAuthorityClient");
      const random = await crypto.getRandomBytesAsync(32);
      const nonce = Array.from(random, byte => byte.toString(16).padStart(2, "0")).join("");
      return readLanguageAuthority(build, nonce, fetch, signal);
    },
  });

export const appLanguagePacks = { ...runtime, start(code: string) {
  if (!PINNED_LANGUAGE_RELEASE?.authority) return runtime.start(code);
  let disposed = false, cleanup = () => {};
  void import("react-native").then(({ AppState }) => {
    if (disposed) return;
    cleanup = bindLanguagePackVisibility(() => runtime.start(code), AppState.currentState === "active", listener => {
      const subscription = AppState.addEventListener("change", state => listener(state === "active"));
      return () => subscription.remove();
    });
  }).catch(() => { /* Bundled text remains available if the lifecycle adapter is unavailable. */ });
  return () => { disposed = true; cleanup(); };
} };
