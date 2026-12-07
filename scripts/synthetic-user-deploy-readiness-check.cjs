const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");
const { Entry } = require("@napi-rs/keyring");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

const root = process.cwd();
const strict = process.argv.includes("--strict");
const failures = [];
const warnings = [];

function read(filePath) {
  return readFileSync(path.join(root, filePath), "utf8");
}

function exists(filePath) {
  return existsSync(path.join(root, filePath));
}

function requireFile(filePath) {
  if (!exists(filePath)) failures.push(`${filePath} is missing.`);
}

function requireContains(filePath, markers) {
  const content = exists(filePath) ? read(filePath) : "";
  for (const marker of markers) {
    if (!content.includes(marker)) failures.push(`${filePath} is missing required marker: ${marker}`);
  }
}

function forbidContains(filePath, markers) {
  const content = exists(filePath) ? read(filePath) : "";
  for (const marker of markers) {
    if (content.includes(marker)) failures.push(`${filePath} must not contain production synthetic creation marker: ${marker}`);
  }
}

async function verifyRemoteDisabledFunctions() {
  loadLocalTargetContext({ root });
  const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
  if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("Invalid target project ref.");

  const email = "kurdish.designer@gmail.com";
  const anonKey = new Entry("kurdlove-supabase-anon", projectRef).getPassword();
  const password = new Entry(`kurdlove-super-admin-${projectRef}`, email).getPassword();
  if (!anonKey || !password) throw new Error("Remote disablement credentials are missing.");

  const baseUrl = `https://${projectRef}.supabase.co`;
  const authResponse = await fetch(`${baseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anonKey, "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const session = await authResponse.json().catch(() => ({}));
  if (!authResponse.ok || !session.access_token) throw new Error(`Admin sign-in returned ${authResponse.status}.`);

  try {
    for (const functionName of [
      "admin-create-synthetic-users",
      "admin-generate-curated-synthetic-users",
      "admin-upload-synthetic-photo",
    ]) {
      const response = await fetch(`${baseUrl}/functions/v1/${functionName}`, {
        method: "POST",
        headers: {
          apikey: anonKey,
          authorization: `Bearer ${session.access_token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ mode: "dry_run" }),
      });
      if (response.status !== 410) {
        throw new Error(`${functionName} returned ${response.status}; expected 410.`);
      }
    }
  } finally {
    await fetch(`${baseUrl}/auth/v1/logout`, {
      method: "POST",
      headers: { apikey: anonKey, authorization: `Bearer ${session.access_token}` },
    }).catch(() => undefined);
  }
}

requireFile("supabase/functions/admin-generate-curated-synthetic-users/index.ts");
requireFile("supabase/functions/admin-upload-synthetic-photo/index.ts");
requireFile("supabase/functions/admin-create-synthetic-users/index.ts");
requireFile("supabase/migrations/202607080001_paginated_synthetic_user_readiness.sql");

requireContains("supabase/config.toml", [
  "[functions.admin-generate-curated-synthetic-users]",
  "[functions.admin-upload-synthetic-photo]",
  "verify_jwt = true",
]);

requireContains("supabase/functions/admin-generate-curated-synthetic-users/index.ts", [
  "Synthetic user generation is disabled in production.",
  "{ status: 410 }",
]);

requireContains("supabase/functions/admin-upload-synthetic-photo/index.ts", [
  "Synthetic profile photo upload is disabled in production.",
  "{ status: 410 }",
]);

requireContains("supabase/functions/admin-create-synthetic-users/index.ts", [
  "Synthetic user creation/import is disabled in production.",
  "{ status: 410 }",
  "mode === \"hide_batch\"",
]);

forbidContains("supabase/functions/admin-generate-curated-synthetic-users/index.ts", [
  "buildCandidate",
  "makeAvatarPng",
  "admin_generate_curated_synthetic_users",
  "admin_generate_curated_synthetic_photo",
  "admin-create-synthetic-users",
  ".upload(",
]);

forbidContains("supabase/functions/admin-upload-synthetic-photo/index.ts", [
  "decodeBase64",
  "admin_upload_synthetic_photo",
  ".upload(",
  "profile_photo:",
]);

forbidContains("supabase/functions/admin-create-synthetic-users/index.ts", [
  "createHiddenBatch",
  "validateCandidate",
  "validateStorageObjects",
  "insertSyntheticContentPack",
  "randomPassword",
  ".createUser(",
  "mode === \"create_hidden\"",
  "mode === \"dry_run\"",
  "admin_create_synthetic_users",
  "admin_synthetic_user_dry_run",
]);

requireContains("apps/web/app/admin/page.tsx", [
  "Read-only test inventory with mandatory AI disclosure and no real interactions.",
  "These profiles are always labeled as AI-generated",
  'client.rpc("admin_set_beta_synthetic_pool"',
  "cleanup only",
  "This only sends the existing batch to the production cleanup path.",
]);

forbidContains("apps/web/app/admin/page.tsx", [
  "SYNTHETIC_CREATION_ENABLED",
  "SyntheticPreflightPanel",
  "getSyntheticCandidateTemplate",
  "syntheticJsonOnlyPrompt",
  "Upload candidate JSON",
  "Upload profile photos",
  "Copy JSON generation prompt",
  "Create hidden batch",
  "admin-generate-curated-synthetic-users",
  "admin-upload-synthetic-photo",
  "Generate locally + hidden batch",
  "Generate 100-user curated pilot",
]);

async function main() {
  try {
    await verifyRemoteDisabledFunctions();
  } catch (error) {
    warnings.push(`Remote Supabase functions were not verified: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (strict) failures.push(...warnings);

  if (failures.length > 0) {
    console.error("Synthetic production disablement check failed:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
    return;
  }

  console.log("Synthetic production disablement check passed.");
  if (warnings.length > 0) {
    console.log("\nDeployment warnings:");
    for (const warning of warnings) console.log(`- ${warning}`);
    console.log("\nStrict mode will fail until these are resolved: pnpm synthetic:deploy-check:strict");
  } else {
    console.log("Remote disablement verified: all three production endpoints return 410.");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
