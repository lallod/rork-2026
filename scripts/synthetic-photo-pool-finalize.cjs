#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const path = require("node:path");

const args = process.argv.slice(2);

function argValue(name, fallback = "") {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1] || fallback;
}

function hasFlag(name) {
  return args.includes(name);
}

function printHelp() {
  console.log(`Usage:
  pnpm synthetic:photo-pool:finalize -- --base-url https://your-domain.com/synthetic-pool-realistic-pilot
  pnpm synthetic:photo-pool:finalize -- --base-url https://your-domain.com/synthetic-pool-realistic-pilot --apply --confirm-production-write
  pnpm synthetic:photo-pool:finalize -- --base-url https://your-domain.com/pool --manifest path/to/manifest.csv --dir path/to/images --synthetic-identities 30

Dry-run is the default. With --apply and --confirm-production-write, this verifies hosted images,
imports hosted URLs, assigns 4 images per synthetic profile, syncs profile_photos, and checks status.
`);
}

if (hasFlag("--help") || hasFlag("-h")) {
  printHelp();
  process.exit(0);
}

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, {
    cwd: process.cwd(),
    shell: false,
    stdio: "inherit",
  });

  if (result.status !== 0) {
    throw new Error(`${command} ${commandArgs.join(" ")} failed with exit code ${result.status}`);
  }
}

function cleanBaseUrl(value) {
  const trimmed = String(value || "").trim().replace(/\/+$/, "");
  if (!/^https:\/\//i.test(trimmed)) {
    throw new Error("--base-url or SYNTHETIC_PHOTO_POOL_BASE_URL must be a real HTTPS URL.");
  }
  return trimmed;
}

function isPlaceholderHost(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === "example.com" || host === "example.org" || host === "example.net" || host.endsWith(".test") || host.endsWith(".localhost");
  } catch {
    return true;
  }
}

const baseUrl = cleanBaseUrl(argValue("--base-url", process.env.SYNTHETIC_PHOTO_POOL_BASE_URL || ""));
const manifest = argValue("--manifest", "docs/synthetic-photo-pool-realistic-pilot-hosted-manifest.csv");
const imageDir = argValue("--dir", "sites/synthetic-photo-pool-host/public/synthetic-pool-realistic-pilot");
const syntheticIdentities = argValue("--synthetic-identities", "40");
const photosPerProfile = argValue("--photos-per-profile", "4");
const apply = hasFlag("--apply");

if (isPlaceholderHost(baseUrl)) {
  throw new Error("Use a real public HTTPS host, not localhost or a placeholder domain.");
}

console.log("Synthetic photo pool finalize");
console.log(`- base URL: ${baseUrl}`);
console.log(`- manifest: ${manifest}`);
console.log(`- image directory: ${imageDir}`);
console.log(`- expected identities: ${syntheticIdentities}`);
console.log(`- photos per profile: ${photosPerProfile}`);
console.log(`- mode: ${apply ? "apply" : "dry-run"}`);

if (!apply) {
  run(process.execPath, [
    path.join("scripts", "synthetic-photo-pool-readiness-check.cjs"),
    "--base-url",
    baseUrl,
    "--manifest",
    manifest,
    "--dir",
    imageDir,
    "--photos-per-profile",
    photosPerProfile,
    "--synthetic-identities",
    syntheticIdentities,
  ]);
  run(process.execPath, [
    path.join("scripts", "synthetic-photo-pool-verify-host.cjs"),
    "--base-url",
    baseUrl,
    "--manifest",
    manifest,
    "--sample",
    "24",
  ]);
  run(process.execPath, [
    path.join("scripts", "synthetic-photo-pool-hosted-import.cjs"),
    "--base-url",
    baseUrl,
    "--manifest",
    manifest,
    "--photos-per-profile",
    photosPerProfile,
  ]);
  console.log("\nDry-run passed. Add --apply --confirm-production-write to write to Supabase.");
  process.exit(0);
}

if (!hasFlag("--confirm-production-write")) {
  throw new Error("--apply requires --confirm-production-write because this writes hosted URLs and assignments to Supabase.");
}

run(process.execPath, [
  path.join("scripts", "synthetic-photo-pool-verify-host.cjs"),
  "--base-url",
  baseUrl,
  "--manifest",
  manifest,
  "--all",
]);

run(process.execPath, [
  path.join("scripts", "synthetic-photo-pool-hosted-import.cjs"),
  "--base-url",
  baseUrl,
  "--manifest",
  manifest,
  "--photos-per-profile",
  photosPerProfile,
  "--apply",
  "--assign",
  "--sync",
  "--verify-all",
]);

run(process.execPath, [
  path.join("scripts", "synthetic-photo-pool-status.cjs"),
  "--photos-per-profile",
  photosPerProfile,
]);

console.log("\nSynthetic photo pool finalize complete.");
