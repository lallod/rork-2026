const { existsSync, readdirSync, readFileSync } = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const failures = [];

function read(filePath) {
  return readFileSync(path.join(root, filePath), "utf8");
}

function exists(filePath) {
  return existsSync(path.join(root, filePath));
}

function loadEnv(filePath) {
  if (!exists(filePath)) return {};
  const values = {};
  for (const line of read(filePath).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [key, ...rest] = trimmed.split("=");
    values[key.trim()] = rest.join("=").trim().replace(/^["']|["']$/g, "");
  }
  return values;
}

function requireFile(filePath, label = filePath) {
  if (!exists(filePath)) failures.push(`${label} is missing.`);
}

function requireContains(filePath, needles) {
  const content = exists(filePath) ? read(filePath) : "";
  for (const needle of needles) {
    if (!content.includes(needle)) failures.push(`${filePath} is missing required marker: ${needle}`);
  }
}

function walkFiles(dir, predicate, output = []) {
  if (!exists(dir)) return output;
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relativePath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", ".next", "dist", "build"].includes(entry.name)) continue;
      walkFiles(relativePath, predicate, output);
      continue;
    }
    if (predicate(relativePath)) output.push(relativePath);
  }
  return output;
}

function collectInvokedSupabaseFunctions() {
  const files = [
    ...walkFiles(path.join("apps", "web", "app"), (file) => /\.(tsx?|jsx?)$/.test(file)),
    ...walkFiles(path.join("rork-2026-main", "expo", "app"), (file) => /\.(tsx?|jsx?)$/.test(file)),
    ...walkFiles(path.join("rork-2026-main", "expo", "lib"), (file) => /\.(tsx?|jsx?)$/.test(file)),
  ];
  const slugs = new Set();
  const invokePattern = /functions\.invoke(?:<[^>]+>)?\(\s*["']([^"']+)["']/g;
  for (const file of files) {
    const source = read(file);
    let match = invokePattern.exec(source);
    while (match) {
      slugs.add(match[1]);
      match = invokePattern.exec(source);
    }
  }
  return Array.from(slugs).sort();
}

const easConfig = JSON.parse(read("rork-2026-main/expo/eas.json"));
const expoEnv = {
  ...loadEnv("rork-2026-main/expo/.env"),
  ...(easConfig.build?.production?.env ?? {}),
  ...process.env,
};
if (expoEnv.EXPO_PUBLIC_AUTH_PROVIDER !== "supabase") {
  failures.push("rork-2026-main/expo must use EXPO_PUBLIC_AUTH_PROVIDER=supabase for production.");
}
if (!String(expoEnv.EXPO_PUBLIC_SUPABASE_URL ?? "").startsWith("https://")) {
  failures.push("rork-2026-main/expo must have a production EXPO_PUBLIC_SUPABASE_URL.");
}
if (!String(expoEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "").trim()) {
  failures.push("rork-2026-main/expo must have EXPO_PUBLIC_SUPABASE_ANON_KEY.");
}
if (expoEnv.EXPO_PUBLIC_REQUIRE_AUTH !== "true") {
  failures.push("rork-2026-main/expo must require auth in production.");
}
if (expoEnv.EXPO_PUBLIC_REQUIRE_BETA_INVITE !== "true" && expoEnv.EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED !== "true") {
  failures.push("rork-2026-main/expo must remain invite-only until public signup has explicit release approval.");
}

for (const key of ["EXPO_PUBLIC_ALLOW_DEMO_ACCESS", "EXPO_PUBLIC_ENABLE_DEMO_TOOLS"]) {
  if (String(expoEnv[key] ?? "false").toLowerCase() === "true") {
    failures.push(`${key} must be false for production.`);
  }
}

requireFile("supabase/config.toml");
requireFile("supabase/seed.sql");
requireFile("supabase/migrations/202606260001_initial_platform.sql");
requireContains("supabase/config.toml", [
  'project_id = "eauapgyhgzzasibwfxpp"',
  "[functions.complete-onboarding]",
  "[functions.delete-account-soft]",
  "[functions.admin-update-user-status]",
  "[functions.admin-update-profile-data]",
  "[functions.admin-update-content-data]",
  "[functions.admin-update-safety-data]",
  "[functions.admin-upsert-master-data]",
  "[functions.admin-moderate-content]",
  "[functions.admin-create-synthetic-users]",
  "[functions.admin-upload-synthetic-photo]",
  "[functions.admin-generate-curated-synthetic-users]",
]);

const supabaseConfigSource = read("supabase/config.toml");
for (const functionSlug of collectInvokedSupabaseFunctions()) {
  if (!supabaseConfigSource.includes(`[functions.${functionSlug}]`)) {
    failures.push(`Supabase function ${functionSlug} is invoked by the active app/admin but missing from supabase/config.toml.`);
  }
  requireFile(`supabase/functions/${functionSlug}/index.ts`, `Supabase Edge Function ${functionSlug}`);
}

requireContains("supabase/migrations/202606260001_initial_platform.sql", [
  "create table if not exists public.profiles",
  "create table if not exists public.profile_photos",
  "create table if not exists public.user_locations",
  "create table if not exists public.dating_preferences",
  "create table if not exists public.posts",
  "create table if not exists public.stories",
  "create table if not exists public.messages",
  "create table if not exists public.service_providers",
  "create table if not exists public.events",
  "create table if not exists public.questions",
  "create table if not exists public.notifications",
  "create table if not exists public.memberships",
  "insert into storage.buckets",
  "profile-photos",
  "post-media",
  "story-media",
  "service-media",
  "event-media",
  "reports-media",
  "alter table public.profiles enable row level security",
]);

for (const functionName of [
  "complete-onboarding",
  "delete-account-soft",
  "admin-update-user-status",
  "admin-auth-user-action",
  "admin-update-profile-data",
  "admin-update-content-data",
  "admin-update-safety-data",
  "admin-upsert-master-data",
  "admin-synthetic-user-preflight",
  "admin-create-synthetic-users",
  "admin-upload-synthetic-photo",
  "admin-generate-curated-synthetic-users",
  "admin-moderate-content",
]) {
  requireFile(`supabase/functions/${functionName}/index.ts`, `Supabase Edge Function ${functionName}`);
}

const migrationsDir = path.join(root, "supabase", "migrations");
const migrationFiles = existsSync(migrationsDir) ? readdirSync(migrationsDir).filter((file) => file.endsWith(".sql")) : [];
if (migrationFiles.length < 5) {
  failures.push("Supabase migrations look incomplete; expected platform, gaps, admin, safety, and synthetic migrations.");
}

const activeExpoApiClient = read("rork-2026-main/expo/lib/api/client.ts");
if (activeExpoApiClient.includes("janeway.replit.dev") || activeExpoApiClient.includes("rork-expo-baseline-backend.rork.app")) {
  failures.push("Active Expo API client contains a stale hosted API URL.");
}

if (failures.length > 0) {
  console.error("Supabase production architecture check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Supabase production architecture check passed.");
