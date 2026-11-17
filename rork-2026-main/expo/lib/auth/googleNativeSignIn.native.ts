import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";

export type GoogleCredential = { idToken: string; nonce?: string };
export type GoogleNativeOptions = { webClientId: string; iosClientId?: string };

let pending = false;

export async function requestNativeGoogleCredential(
  options: GoogleNativeOptions,
  isCurrent: () => boolean,
): Promise<GoogleCredential | null> {
  if (pending || !isCurrent()) return null;
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    || !options.webClientId.trim()
    || (Platform.OS !== "android" && Platform.OS !== "ios")
    || (Platform.OS === "ios" && !options.iosClientId?.trim())) {
    throw new Error("Google sign-in is not ready yet.");
  }

  pending = true;
  let client: typeof import("react-native-nitro-google-signin").GoogleOneTapSignIn | undefined;
  try {
    // Lazy loading keeps Expo Go and older binaries usable while Google is off.
    client = (await import("react-native-nitro-google-signin")).GoogleOneTapSignIn;
    const nonce = Crypto.randomUUID();
    const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
    if (!isCurrent()) return null;
    client.configure({
      webClientId: options.webClientId.trim(),
      iosClientId: options.iosClientId?.trim() || undefined,
      nonce: hashedNonce,
      offlineAccess: false,
      autoSelectOnSignIn: false,
      scopes: [],
    });
    await client.checkPlayServices(false);
    if (!isCurrent()) return null;
    const result = await client.presentExplicitSignIn();
    if (!isCurrent() || result.type === "cancelled") return null;
    if (result.type !== "success" || !result.data?.idToken?.trim()) {
      throw new Error("Google did not return an ID token. Try again.");
    }
    return { idToken: result.data.idToken, nonce };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "SIGN_IN_CANCELLED") return null;
    throw error;
  } finally {
    try {
      // Only Supabase owns the app session; do not retain a second Google session.
      if (client) await client.signOut();
    } finally {
      pending = false;
    }
  }
}
