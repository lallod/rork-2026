export type GoogleCredential = { idToken: string; nonce?: string };
export type GoogleNativeOptions = { webClientId: string; iosClientId?: string };

// Metro replaces this module on native platforms. Web must not load Nitro.
export async function requestNativeGoogleCredential(
  _options: GoogleNativeOptions,
  _isCurrent: () => boolean,
): Promise<GoogleCredential | null> {
  throw new Error("Google sign-in is not ready yet.");
}
