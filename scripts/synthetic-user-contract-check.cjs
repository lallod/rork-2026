const fs = require("node:fs");
const path = require("node:path");

const failures = [];
const migrationRoot = path.join("supabase", "migrations");
const functionRoot = path.join("supabase", "functions");
const migrationFiles = fs.existsSync(migrationRoot)
  ? fs.readdirSync(migrationRoot).filter((file) => file.endsWith(".sql")).map((file) => path.join(migrationRoot, file))
  : [];
const migrationSource = migrationFiles.map((file) => fs.readFileSync(file, "utf8")).join("\n").replace(/\r\n/g, "\n").toLowerCase();
const functionSource = fs.existsSync(functionRoot)
  ? fs.readdirSync(functionRoot, { recursive: true })
    .filter((file) => String(file).endsWith(".ts"))
    .map((file) => fs.readFileSync(path.join(functionRoot, String(file)), "utf8"))
    .join("\n")
    .replace(/\r\n/g, "\n")
    .toLowerCase()
  : "";

function fail(message) {
  failures.push(message);
}

function requireMigrationText(expected, message) {
  if (!migrationSource.includes(expected.toLowerCase())) {
    fail(message);
  }
}

function forbidMigrationPattern(pattern, message) {
  if (pattern.test(migrationSource)) {
    fail(message);
  }
}

function requireFunctionText(expected, message) {
  if (!functionSource.includes(expected.toLowerCase())) {
    fail(message);
  }
}

function forbidFunctionPattern(pattern, message) {
  if (pattern.test(functionSource)) {
    fail(message);
  }
}

forbidMigrationPattern(
  /create\s+table\s+(if\s+not\s+exists\s+)?(public\.)?(demo_users|synthetic_users|generated_users|seed_users)\b/,
  "Synthetic/demo users must not use a separate user table. Use auth.users + public.profiles with internal metadata.",
);

[
  "add column if not exists is_synthetic_user boolean not null default false",
  "add column if not exists synthetic_source text",
  "add column if not exists created_by_admin_id uuid references public.profiles(user_id) on delete set null",
  "add column if not exists created_from_admin_tool boolean not null default false",
  "add column if not exists synthetic_batch_id uuid",
  "add column if not exists synthetic_metadata jsonb not null default '{}'",
  "prevent_profile_synthetic_metadata_escalation",
  "create or replace function public.profile_completion_report(target_user_id uuid)",
  "public.is_public_dating_profile(target_user_id)",
  "create or replace function public.enforce_synthetic_profile_public_gate()",
  "synthetic users cannot be activated before profile completion",
  "create or replace function public.synthetic_user_readiness_report()",
  "only admins can read synthetic user readiness",
  "add column if not exists identity_key text",
  "add column if not exists image_slot integer",
  "identity-safe assignment inserted",
].forEach((expected) => {
  requireMigrationText(expected, `Missing synthetic user contract migration guard: ${expected}`);
});

[
  "profile.birthday_valid_age_18_100",
  "profile_photos.primary_photo",
  "media_assets.profile_photo_asset",
  "admin_synthetic_user_preflight",
  "hide_batch",
  "body.candidate",
  "profile_photos.${index}.matching_media_asset",
  "storage object does not exist",
  ".storage",
  ".list(folder",
  "synthetic user creation/import is disabled in production",
  "synthetic profile photo upload is disabled in production",
  "synthetic user generation is disabled in production",
  "only active real super admins can hide synthetic batches",
  "status: \"hidden\"",
  "profile_visibility: \"none\"",
].forEach((expected) => {
  requireFunctionText(expected, `Missing synthetic user preflight function guard: ${expected}`);
});

[
  [/supabase\.auth\.admin\.createuser/i, "Production synthetic functions must not create auth users."],
  [/insertSyntheticContentPack/i, "Production synthetic functions must not insert synthetic content packs."],
  [/admin_create_synthetic_users/i, "Production synthetic functions must not keep synthetic creation audit actions."],
  [/admin_upload_synthetic_photo/i, "Production synthetic functions must not keep synthetic photo upload audit actions."],
  [/admin_generate_curated_synthetic/i, "Production synthetic functions must not keep curated synthetic generation actions."],
  [/mode\s*===\s*["']create_hidden["']/i, "Production synthetic functions must not keep create_hidden mode."],
  [/mode\s*===\s*["']dry_run["']/i, "Production synthetic functions must not keep dry_run creation mode."],
].forEach(([pattern, message]) => forbidFunctionPattern(pattern, message));

[
  "create table if not exists public.synthetic_user_batches",
  "synthetic_user_batches_status_check",
  "synthetic_user_batches_admin_select",
  "profiles_synthetic_batch_lookup_idx",
].forEach((expected) => {
  requireMigrationText(expected, `Missing synthetic user batch migration guard: ${expected}`);
});

const contractPath = path.join("docs", "synthetic-user-contract.md");
if (!fs.existsSync(contractPath)) {
  fail("docs/synthetic-user-contract.md is required.");
} else {
  const contract = fs.readFileSync(contractPath, "utf8").toLowerCase();
  [
    "same data model",
    "profile_photos",
    "media_assets",
    "user_locations",
    "kurdish_culture_info",
    "dating_preferences",
    "user_settings",
    "public gate",
    "identity_key",
    "image_slot",
    "never be counted as real people",
  ].forEach((expected) => {
    if (!contract.includes(expected)) {
      fail(`Synthetic user contract doc is missing: ${expected}`);
    }
  });
}

if (failures.length) {
  console.error("Synthetic user contract check failed.");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Synthetic user contract check passed: synthetic users share the real user schema with admin-only metadata.");
