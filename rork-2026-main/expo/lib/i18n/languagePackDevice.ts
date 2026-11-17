import AsyncStorage from "@react-native-async-storage/async-storage";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { fetch } from "expo/fetch";
import { Platform } from "react-native";
import type { LanguagePackBuild, TrustedLanguageRelease } from "./pack-contract.generated/languagePackContract";
import { createLanguagePackLoader } from "./languagePackLoader";
import { downloadLanguagePack } from "./languagePackTransport";
import { createPlatformLanguagePackCache } from "./languagePackCache";

const cache = createPlatformLanguagePackCache(AsyncStorage, Platform.OS,
  Platform.OS === "web" && typeof navigator !== "undefined" ? navigator.locks : undefined);

export async function reconcileDeviceLanguagePackCache(build: LanguagePackBuild, release: TrustedLanguageRelease, signal: AbortSignal) {
  if (signal.aborted) return;
  await cache.open(build, release, signal).prune();
}

// The cache is disposable public text, never release authority or a user-data store.
export function createDeviceLanguagePackLoader(build: LanguagePackBuild, release: TrustedLanguageRelease | null, signal?: AbortSignal) {
  const storage = release ? cache.open(build, release, signal) : AsyncStorage;
  return createLanguagePackLoader(build, release, {
    storage,
    sha256: raw => digestStringAsync(CryptoDigestAlgorithm.SHA256, raw),
    download: (url, bytes, signal) => downloadLanguagePack(fetch, url, bytes, signal),
  });
}
