const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const failures = [];

function readJson(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    failures.push(`Missing required file: ${relativePath}`);
    return null;
  }

  try {
    return JSON.parse(fs.readFileSync(absolutePath, "utf8"));
  } catch (error) {
    failures.push(`Invalid JSON in ${relativePath}: ${error.message}`);
    return null;
  }
}

function readText(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    failures.push(`Missing required file: ${relativePath}`);
    return "";
  }

  return fs.readFileSync(absolutePath, "utf8");
}

function requireEqual(actual, expected, label) {
  if (actual !== expected) {
    failures.push(`${label} must be ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function requireIncludes(values, expected, label) {
  if (!Array.isArray(values) || !values.some((value) => Array.isArray(value) ? value[0] === expected : value === expected)) {
    failures.push(`${label} must include ${expected}`);
  }
}

function pluginOptions(plugins, pluginName) {
  const entry = Array.isArray(plugins)
    ? plugins.find((value) => Array.isArray(value) && value[0] === pluginName)
    : undefined;
  return entry?.[1] ?? {};
}

function requireNonEmpty(value, label) {
  if (typeof value !== "string" || value.trim().length === 0) {
    failures.push(`${label} must be a non-empty string`);
  }
}

function requireBuildProfile(easConfig, profile, label) {
  if (!easConfig?.build?.[profile]) {
    failures.push(`${label} must define EAS build profile "${profile}"`);
  }
}

function requireBuildEnv(easConfig, profile, key, expected, label) {
  const actual = easConfig?.build?.[profile]?.env?.[key];
  if (actual !== expected) {
    failures.push(`${label} ${profile} env ${key} must be ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function forbidBuildEnv(easConfig, profile, key, label) {
  if (Object.prototype.hasOwnProperty.call(easConfig?.build?.[profile]?.env ?? {}, key)) {
    failures.push(`${label} ${profile} env must not set ${key}`);
  }
}

function envKeys(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => line.split("=")[0].trim());
}

function requireUniqueEnvKeys(text, label) {
  const seen = new Set();
  for (const key of envKeys(text)) {
    if (seen.has(key)) {
      failures.push(`${label} has duplicate env key: ${key}`);
    }
    seen.add(key);
  }
}

function requireEnvKey(text, key, label) {
  if (!envKeys(text).includes(key)) {
    failures.push(`${label} must document ${key}`);
  }
}

function envValue(text, key) {
  const line = text.split(/\r?\n/).find((candidate) => candidate.trim().startsWith(`${key}=`));
  return line ? line.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "") : undefined;
}

function forbidEnvKey(text, key, label) {
  if (envKeys(text).includes(key)) {
    failures.push(`${label} must not document removed env key: ${key}`);
  }
}

const activeApp = readJson("rork-2026-main/expo/app.json")?.expo;
const activeEas = readJson("rork-2026-main/expo/eas.json");
const activeEnvExample = readText("rork-2026-main/expo/.env.example");
const rootEasIgnore = readText(".easignore");
const activeEasIgnore = readText("rork-2026-main/expo/.easignore");

if (activeApp) {
  requireEqual(activeApp.slug, "kurdlove", "Active mobile slug");
  requireEqual(activeApp.scheme, "kurdlove", "Active mobile scheme");
  requireEqual(activeApp.ios?.bundleIdentifier, "com.kurdlove.app", "Active iOS bundleIdentifier");
  requireEqual(activeApp.ios?.supportsTablet, false, "Active iOS tablet support");
  requireEqual(activeApp.ios?.infoPlist?.ITSAppUsesNonExemptEncryption, false, "Active iOS encryption declaration");
  requireEqual(activeApp.android?.package, "com.kurdlove.app", "Active Android package");
  requireEqual(activeApp.owner, "lallo", "Active Expo owner");
  requireEqual(activeApp.extra?.eas?.projectId, "d0416f74-338a-46dc-a15d-b5488aee30a3", "Active EAS project ID");
  requireIncludes(activeApp.plugins, "expo-image-picker", "Active mobile plugins");
  requireIncludes(activeApp.plugins, "expo-location", "Active mobile plugins");
  requireIncludes(activeApp.plugins, "expo-notifications", "Active mobile plugins");
  requireIncludes(activeApp.android?.permissions, "android.permission.RECORD_AUDIO", "Active Android permissions");
  requireIncludes(activeApp.android?.permissions, "android.permission.ACCESS_FINE_LOCATION", "Active Android permissions");

  const imagePickerOptions = pluginOptions(activeApp.plugins, "expo-image-picker");
  const locationOptions = pluginOptions(activeApp.plugins, "expo-location");
  const audioOptions = pluginOptions(activeApp.plugins, "expo-audio");
  requireNonEmpty(imagePickerOptions.photosPermission, "Photo-library permission explanation");
  requireNonEmpty(imagePickerOptions.cameraPermission, "Camera permission explanation");
  requireNonEmpty(locationOptions.locationWhenInUsePermission, "Location permission explanation");
  requireNonEmpty(audioOptions.microphonePermission, "Microphone permission explanation");
}

for (const profile of ["development", "preview", "production"]) {
  requireBuildProfile(activeEas, profile, "rork-2026-main/expo/eas.json");
  requireEqual(activeEas?.build?.[profile]?.environment, profile, `EAS ${profile} environment`);
}

requireBuildProfile(activeEas, "preview-simulator", "rork-2026-main/expo/eas.json");
requireEqual(activeEas?.build?.["preview-simulator"]?.extends, "preview", "EAS preview-simulator parent profile");
requireEqual(activeEas?.build?.["preview-simulator"]?.ios?.simulator, true, "EAS preview-simulator iOS simulator flag");

requireEqual(activeEas?.cli?.appVersionSource, "remote", "EAS appVersionSource");
requireEqual(activeEas?.build?.production?.autoIncrement, true, "EAS production autoIncrement");

const supabaseProjectUrlByProfile = {
  preview: "https://jajzwkfwuoxkvisvznet.supabase.co",
  production: "https://eauapgyhgzzasibwfxpp.supabase.co",
};

for (const profile of ["preview", "production"]) {
  requireBuildEnv(activeEas, profile, "EXPO_PUBLIC_AUTH_PROVIDER", "supabase", "rork-2026-main/expo/eas.json");
  requireBuildEnv(activeEas, profile, "EXPO_PUBLIC_SUPABASE_URL", supabaseProjectUrlByProfile[profile], "rork-2026-main/expo/eas.json");
  requireBuildEnv(activeEas, profile, "EXPO_PUBLIC_REQUIRE_AUTH", "true", "rork-2026-main/expo/eas.json");
  requireBuildEnv(activeEas, profile, "SENTRY_DISABLE_AUTO_UPLOAD", "true", "rork-2026-main/expo/eas.json");
  forbidBuildEnv(activeEas, profile, "EXPO_PUBLIC_API_URL", "rork-2026-main/expo/eas.json");
  forbidBuildEnv(activeEas, profile, "EXPO_PUBLIC_RORK_API_BASE_URL", "rork-2026-main/expo/eas.json");
  forbidBuildEnv(activeEas, profile, "EXPO_PUBLIC_ALLOW_DEMO_ACCESS", "rork-2026-main/expo/eas.json");
  forbidBuildEnv(activeEas, profile, "EXPO_PUBLIC_ENABLE_DEMO_TOOLS", "rork-2026-main/expo/eas.json");
}
requireBuildEnv(activeEas, "preview", "EXPO_PUBLIC_REQUIRE_BETA_INVITE", "false", "rork-2026-main/expo/eas.json");
requireBuildEnv(activeEas, "preview", "EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED", "true", "rork-2026-main/expo/eas.json");
requireBuildEnv(activeEas, "preview", "EXPO_PUBLIC_LAUNCH_QA_MODE", "true", "rork-2026-main/expo/eas.json");
requireBuildEnv(activeEas, "production", "EXPO_PUBLIC_REQUIRE_BETA_INVITE", "false", "rork-2026-main/expo/eas.json");
requireBuildEnv(activeEas, "production", "EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED", "true", "rork-2026-main/expo/eas.json");
requireBuildEnv(activeEas, "production", "EXPO_PUBLIC_LAUNCH_QA_MODE", "false", "rork-2026-main/expo/eas.json");
requireBuildEnv(activeEas, "production", "EXPO_PUBLIC_PAYMENTS_ENABLED", "false", "rork-2026-main/expo/eas.json");

requireUniqueEnvKeys(activeEnvExample, "rork-2026-main/expo/.env.example");
requireEnvKey(activeEnvExample, "EXPO_PUBLIC_EAS_PROJECT_ID", "rork-2026-main/expo/.env.example");
requireEnvKey(activeEnvExample, "EXPO_PUBLIC_AUTH_PROVIDER", "rork-2026-main/expo/.env.example");
requireEnvKey(activeEnvExample, "EXPO_PUBLIC_SUPABASE_URL", "rork-2026-main/expo/.env.example");
requireEnvKey(activeEnvExample, "EXPO_PUBLIC_SUPABASE_ANON_KEY", "rork-2026-main/expo/.env.example");
requireEnvKey(activeEnvExample, "EXPO_PUBLIC_REQUIRE_AUTH", "rork-2026-main/expo/.env.example");
requireEnvKey(activeEnvExample, "EXPO_PUBLIC_REQUIRE_BETA_INVITE", "rork-2026-main/expo/.env.example");
requireEqual(envValue(activeEnvExample, "EXPO_PUBLIC_EAS_PROJECT_ID"), "d0416f74-338a-46dc-a15d-b5488aee30a3", "Active env example EAS project ID");
forbidEnvKey(activeEnvExample, "EXPO_PUBLIC_ALLOW_DEMO_ACCESS", "rork-2026-main/expo/.env.example");
forbidEnvKey(activeEnvExample, "EXPO_PUBLIC_ENABLE_DEMO_TOOLS", "rork-2026-main/expo/.env.example");

for (const [ignoreText, label] of [
  [rootEasIgnore, ".easignore"],
  [activeEasIgnore, "rork-2026-main/expo/.easignore"],
]) {
  const patterns = ignoreText.split(/\r?\n/).map((line) => line.trim());
  for (const pattern of ["node_modules/", ".env", ".eas-inspect-archive/"]) {
    if (!patterns.includes(pattern)) {
      failures.push(`${label} must exclude ${pattern}`);
    }
  }
}

const rootIgnorePatterns = rootEasIgnore.split(/\r?\n/).map((line) => line.trim());
if (!rootIgnorePatterns.includes("our-love-story/") && !rootIgnorePatterns.includes("/our-love-story/")) {
  failures.push(".easignore must exclude the unrelated our-love-story workspace");
}

if (failures.length > 0) {
  console.error("Native release readiness check failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Native release readiness check passed: the active Expo app owns the KurdLove production identity and public registration is explicitly approved.");
