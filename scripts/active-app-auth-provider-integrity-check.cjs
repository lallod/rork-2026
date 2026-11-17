const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const failures = [];

function source(file) {
  return fs.readFileSync(path.join(root, file), "utf8");
}

function requireMarkers(file, markers) {
  const contents = source(file);
  for (const marker of markers) {
    if (!contents.includes(marker)) failures.push(`${file} is missing: ${marker}`);
  }
  return contents;
}

const appConfig = JSON.parse(source("rork-2026-main/expo/app.json"));
const appPackage = JSON.parse(source("rork-2026-main/expo/package.json"));
if (appConfig.expo?.ios?.usesAppleSignIn !== true) failures.push("Expo iOS must enable usesAppleSignIn.");
if (!appConfig.expo?.plugins?.includes("expo-apple-authentication")) failures.push("Expo config must include the Apple authentication plugin.");
if (!appPackage.dependencies?.["expo-apple-authentication"]) failures.push("Active Expo app is missing expo-apple-authentication.");
if (!appConfig.expo?.plugins?.includes("./plugins/withGoogleNativeSignIn.cjs")) failures.push("Expo config must include the native Google configuration plugin.");
for (const name of ["react-native-nitro-google-signin", "react-native-nitro-modules"]) {
  if (!appPackage.dependencies?.[name]) failures.push(`Active Expo app is missing ${name}.`);
}

const authScreen = requireMarkers("rork-2026-main/expo/app/auth.tsx", [
  'import * as AppleAuthentication from "expo-apple-authentication"',
  'import * as Crypto from "expo-crypto"',
  "AppleAuthentication.isAvailableAsync()",
  "AppleAuthentication.AppleAuthenticationButton",
  "AppleAuthentication.AppleAuthenticationButtonType.CONTINUE",
  "AppleAuthentication.AppleAuthenticationButtonStyle.BLACK",
  "Crypto.CryptoDigestAlgorithm.SHA256",
  "nonce: hashedNonce",
  "loginWithApple(credential.identityToken, rawNonce",
  "AppleAuthentication.formatFullName(credential.fullName)",
  "ERR_REQUEST_CANCELED",
  "startAppleWebOAuth(isRegistration)",
  "finishAppleWebOAuth(incomingUrl, registrationConsent)",
  'Platform.OS === "web"',
  'testID="auth-apple"',
  "isRecoveryLinkVerified",
  "!isRecoveryLinkVerified || !isAcceptableNewPassword(password)",
  "!account?.isCurrent() || passwordUpdatePending.current",
  'testID="auth-recovery-update"',
  'if (Platform.OS === "web") return <ConfiguredGoogleSignInButton',
  "EXPO_PUBLIC_GOOGLE_NATIVE_SIGN_IN_ENABLED",
  "Constants.executionEnvironment !== ExecutionEnvironment.StoreClient",
  "requestNativeGoogleCredential",
  "loginWithGoogle(credential.idToken, isRegistration && acceptLegalPolicies, credential.nonce)",
]);

requireMarkers("rork-2026-main/expo/lib/auth/googleNativeSignIn.native.ts", [
  "Crypto.randomUUID()",
  "Crypto.CryptoDigestAlgorithm.SHA256",
  "nonce: hashedNonce",
  "offlineAccess: false",
  "autoSelectOnSignIn: false",
  "client.presentExplicitSignIn()",
  "client.signOut()",
]);

requireMarkers("rork-2026-main/expo/lib/supabase/auth.ts", [
  "signInWithSupabaseAppleIdToken",
  'provider: "apple"',
  "nonce,",
  "if (params.code)",
  "if (params.access_token && params.refresh_token)",
  "startSupabaseAppleOAuth",
  "completeSupabaseAppleOAuth",
  'supabase.auth.signInWithOAuth({',
  'provider: "apple"',
  'params.provider !== "apple"',
  "signInWithSupabaseGoogleIdToken(idToken: string, nonce?: string)",
  "...(nonce ? { nonce } : {})",
]);

const supabaseAuth = source("rork-2026-main/expo/lib/supabase/auth.ts");
const recoveryStart = supabaseAuth.indexOf("export async function completeSupabasePasswordRecovery");
const recoveryEnd = supabaseAuth.indexOf("export async function updateSupabasePassword", recoveryStart);
const recoveryBody = recoveryStart >= 0 && recoveryEnd > recoveryStart ? supabaseAuth.slice(recoveryStart, recoveryEnd) : "";
if (!recoveryBody) failures.push("Password recovery function could not be inspected.");
if (recoveryBody.includes("auth.getSession")) failures.push("Password recovery must not accept an unrelated stored session as reset-link proof.");
if (!recoveryBody.includes("return null") || !recoveryBody.includes("data.session?.user.id ?? null")) failures.push("Password recovery must return only the exchanged account ID, or null without link proof.");

const apiAuth = requireMarkers("rork-2026-main/expo/lib/api/auth.ts", [
  "export async function loginWithApple",
  "export async function startAppleWebOAuth",
  "export async function finishAppleWebOAuth",
  "assertSupabaseProfileCanSignIn(existingProfile)",
  "if (!existingProfile && !acceptLegalPolicies)",
  "Choose Create account and accept the current policies first.",
  "updateSupabaseAuthUser",
  'acceptCurrentLegalPolicies("apple_registration", client)',
  "await clearRejectedSupabaseSession(account)",
  "createAccountSupabaseClient(account.accessToken)",
]);
if ((apiAuth.match(/if \(!existingProfile && !acceptLegalPolicies\)/gu) || []).length !== 2) {
  failures.push("Google and Apple must both reject new social accounts outside the consented registration flow.");
}

requireMarkers("rork-2026-main/expo/lib/api/legal.ts", ["apple_registration"]);
requireMarkers("supabase/migrations/202608020012_apple_legal_consent_source.sql", [
  "user_legal_consents_source_check",
  "apple_registration",
  "security definer",
  "Authentication required.",
  "An available real profile is required.",
  "grant execute on function public.accept_current_legal_policies",
]);

if (!authScreen.includes("isRegistration && !acceptLegalPolicies")) {
  failures.push("Apple registration must remain disabled until current legal policies are accepted.");
}

if (failures.length) {
  console.error("Active app auth provider integrity check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Active app auth provider integrity check passed: native and web Apple sign-in, Google sign-in, and fail-closed password recovery are wired to Supabase and versioned legal consent.");
