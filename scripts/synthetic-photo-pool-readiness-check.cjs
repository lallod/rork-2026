#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = process.cwd();
const args = process.argv.slice(2);
const failures = [];
const warnings = [];

const IMAGE_EXTENSIONS = new Set([".avif", ".jpg", ".jpeg", ".png", ".webp"]);
const DEFAULT_SYNTHETIC_IDENTITIES = 40;
const DEFAULT_PHOTOS_PER_PROFILE = 4;

function hasFlag(name) {
  return args.includes(name);
}

function argValue(name, fallback = "") {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1] || fallback;
}

function numberValue(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function printHelp() {
  console.log(`Usage:
  pnpm synthetic:photo-pool:readiness-check
  pnpm synthetic:photo-pool:readiness-check -- --remote
  pnpm synthetic:photo-pool:readiness-check -- --strict
  pnpm synthetic:photo-pool:readiness-check -- --manifest path/to/manifest.csv --dir path/to/images --synthetic-identities 30

Checks whether the synthetic hosted photo pool is ready for production.
It does not write to Supabase or delete storage objects.
`);
}

if (hasFlag("--help") || hasFlag("-h")) {
  printHelp();
  process.exit(0);
}

function requireFile(filePath) {
  if (!fs.existsSync(path.join(root, filePath))) failures.push(`${filePath} is missing.`);
}

function requireContains(filePath, markers) {
  const absolute = path.join(root, filePath);
  const content = fs.existsSync(absolute) ? fs.readFileSync(absolute, "utf8") : "";
  for (const marker of markers) {
    if (!content.includes(marker)) failures.push(`${filePath} is missing required marker: ${marker}`);
  }
}

function isPlaceholderHost(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === "example.com" || host === "example.org" || host === "example.net" || host.endsWith(".test") || host.endsWith(".localhost");
  } catch {
    return true;
  }
}

function cleanBaseUrl(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

function countPoolImages(poolDirValue) {
  const poolDir = path.resolve(root, poolDirValue);
  if (!fs.existsSync(poolDir)) return { count: 0, bytes: 0, filenames: [] };

  const files = fs.readdirSync(poolDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  return files.reduce((summary, entry) => {
      const stats = fs.statSync(path.join(poolDir, entry.name));
      return {
        count: summary.count + 1,
        bytes: summary.bytes + stats.size,
        filenames: [...summary.filenames, entry.name],
      };
    }, { count: 0, bytes: 0, filenames: [] });
}

function csvCells(line) {
  const cells = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

function inspectManifest(photosPerProfile, manifestValue) {
  const manifestPath = path.resolve(root, manifestValue);
  if (!fs.existsSync(manifestPath)) return { rows: 0, identities: 0, filenames: [], issues: ["Hosted manifest is missing."] };
  const lines = fs.readFileSync(manifestPath, "utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const header = csvCells(lines[0] || "").map((cell) => cell.toLowerCase());
  const identityIndex = header.indexOf("identity_key");
  const slotIndex = header.indexOf("image_slot");
  const genderIndex = header.indexOf("presentation_gender");
  const filenameIndex = header.indexOf("filename");
  if (filenameIndex < 0 || identityIndex < 0 || slotIndex < 0 || genderIndex < 0) {
    return { rows: Math.max(0, lines.length - 1), identities: 0, filenames: [], issues: ["Hosted manifest needs filename, identity_key, image_slot, and presentation_gender columns."] };
  }

  const groups = new Map();
  const issues = [];
  const filenames = [];
  const seenFilenames = new Set();
  for (const line of lines.slice(1)) {
    const cells = csvCells(line);
    const filename = String(cells[filenameIndex] || "").trim();
    const identity = String(cells[identityIndex] || "").trim();
    const slot = Number(cells[slotIndex]);
    const gender = String(cells[genderIndex] || "").trim().toLowerCase();
    if (!filename || seenFilenames.has(filename)) issues.push(`Hosted manifest has a blank or duplicate filename: ${filename || "<blank>"}.`);
    if (filename) {
      seenFilenames.add(filename);
      filenames.push(filename);
    }
    if (!identity || !Number.isInteger(slot)) {
      issues.push("Hosted manifest contains blank or invalid identity metadata.");
      continue;
    }
    const group = groups.get(identity) || { slots: new Set(), genders: new Set() };
    if (group.slots.has(slot)) issues.push(`Identity ${identity} repeats image slot ${slot}.`);
    group.slots.add(slot);
    if (gender) group.genders.add(gender);
    groups.set(identity, group);
  }

  const expected = Array.from({ length: photosPerProfile }, (_, index) => index);
  for (const [identity, group] of groups) {
    if (group.slots.size !== photosPerProfile || expected.some((slot) => !group.slots.has(slot))) {
      issues.push(`Identity ${identity} must contain exactly image slots 0-${photosPerProfile - 1}.`);
    }
    if (group.genders.size !== 1) issues.push(`Identity ${identity} must have one consistent presentation gender.`);
  }
  return { rows: Math.max(0, lines.length - 1), identities: groups.size, filenames, issues: [...new Set(issues)] };
}

function runRemoteStatus() {
  const result = spawnSync(process.execPath, [path.join("scripts", "synthetic-photo-pool-status.cjs")], {
    cwd: root,
    encoding: "utf8",
    shell: false,
    stdio: "pipe",
  });

  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) failures.push("Remote Supabase synthetic photo pool is not ready for assign+sync.");
}

const syntheticIdentities = numberValue(argValue("--synthetic-identities", String(DEFAULT_SYNTHETIC_IDENTITIES)), DEFAULT_SYNTHETIC_IDENTITIES);
const photosPerProfile = numberValue(argValue("--photos-per-profile", String(DEFAULT_PHOTOS_PER_PROFILE)), DEFAULT_PHOTOS_PER_PROFILE);
const manifestPath = argValue("--manifest", "docs/synthetic-photo-pool-realistic-pilot-hosted-manifest.csv");
const poolDir = argValue("--dir", "sites/synthetic-photo-pool-host/public/synthetic-pool-realistic-pilot");
const recommendedMinimum = syntheticIdentities * photosPerProfile;
const pool = countPoolImages(poolDir);
const manifest = inspectManifest(photosPerProfile, manifestPath);
const baseUrl = cleanBaseUrl(process.env.SYNTHETIC_PHOTO_POOL_BASE_URL || argValue("--base-url"));

requireFile("scripts/synthetic-photo-pool-status.cjs");
requireFile("scripts/synthetic-photo-pool-hosted-import.cjs");
requireFile("scripts/synthetic-photo-pool-verify-host.cjs");
requireFile("scripts/synthetic-photo-pool-finalize.cjs");
requireFile("scripts/synthetic-photo-pool-cleanup-legacy-storage.cjs");
requireFile("scripts/synthetic-photo-realistic-pilot-check.cjs");
requireFile("supabase/migrations/202607160001_synthetic_photo_pool.sql");
requireFile("supabase/migrations/202607160002_synthetic_photo_pool_storage_guard.sql");
requireFile("supabase/migrations/202607160003_synthetic_photo_pool_external_url_unique.sql");
requireFile("supabase/migrations/202607160004_synthetic_photo_pool_admin_status.sql");
requireFile("supabase/migrations/202607160005_synthetic_photo_pool_admin_status_type_fix.sql");
requireFile("supabase/migrations/202608050001_synthetic_photo_identity_groups.sql");
requireFile("docs/synthetic-photo-pool-hosting-runbook.md");
requireFile("docs/synthetic-photo-pool-realistic-pilot-hosted-manifest.csv");

requireContains("scripts/synthetic-photo-pool-hosted-import.cjs", [
  "verifyHostedImages",
  "--skip-host-verify",
  "--apply requires the real hosted base URL",
  "validateIdentityGroups",
]);

requireContains("supabase/migrations/202608050001_synthetic_photo_identity_groups.sql", [
  "add column if not exists identity_key text",
  "add column if not exists image_slot integer",
  "Identity-safe assignment inserted",
]);

requireContains("scripts/synthetic-photo-pool-cleanup-legacy-storage.cjs", [
  "--confirm-delete-legacy-synthetic-storage",
  "real_profile_photo_rows_using_legacy_synthetic",
  "profile_photos has not been synced to hosted external URLs",
]);

requireContains("supabase/migrations/202607160005_synthetic_photo_pool_admin_status_type_fix.sql", [
  "admin_synthetic_photo_pool_status",
  "ready_for_legacy_cleanup",
  "old_synthetic_storage_bytes",
]);

requireContains("supabase/migrations/202607160002_synthetic_photo_pool_storage_guard.sql", [
  "guard_legacy_synthetic_storage_path",
  "storage_path like 'synthetic/%'",
  "synthetic-pool/",
]);

if (pool.count < recommendedMinimum) {
  failures.push(`Local synthetic photo pool has ${pool.count} images, below recommended minimum ${recommendedMinimum}.`);
}

if (manifest.rows < recommendedMinimum) {
  failures.push(`Synthetic hosted manifest has ${manifest.rows} rows, below recommended minimum ${recommendedMinimum}.`);
}
failures.push(...manifest.issues);
const localFilenames = new Set(pool.filenames);
const manifestFilenames = new Set(manifest.filenames);
const missingLocalFiles = manifest.filenames.filter((filename) => !localFilenames.has(filename));
const unmanifestedFiles = pool.filenames.filter((filename) => !manifestFilenames.has(filename));
if (missingLocalFiles.length) {
  failures.push(`Hosted manifest references ${missingLocalFiles.length} missing local image(s): ${missingLocalFiles.slice(0, 5).join(", ")}.`);
}
if (unmanifestedFiles.length) {
  failures.push(`Image directory contains ${unmanifestedFiles.length} unmanifested image(s): ${unmanifestedFiles.slice(0, 5).join(", ")}.`);
}

if (!baseUrl) {
  failures.push("SYNTHETIC_PHOTO_POOL_BASE_URL is missing. Add the real public HTTPS /synthetic-pool URL before production import.");
} else if (!/^https:\/\//i.test(baseUrl) || isPlaceholderHost(baseUrl)) {
  failures.push("SYNTHETIC_PHOTO_POOL_BASE_URL must be a real public HTTPS URL, not localhost or a placeholder.");
}

if (hasFlag("--remote")) {
  runRemoteStatus();
} else {
  warnings.push("Remote Supabase pool status was not checked. Run with --remote before final launch.");
}

console.log("Synthetic photo pool readiness");
console.log(`- local pool images: ${pool.count}`);
console.log(`- local pool size: ${(pool.bytes / 1024 / 1024).toFixed(2)} MB`);
console.log(`- manifest rows: ${manifest.rows}`);
console.log(`- coherent identities: ${manifest.identities}`);
console.log(`- manifest: ${manifestPath}`);
console.log(`- image directory: ${poolDir}`);
console.log(`- recommended minimum: ${recommendedMinimum}`);
console.log(`- hosted base URL: ${baseUrl || "missing"}`);

if (warnings.length) {
  console.log("\nWarnings:");
  for (const warning of warnings) console.log(`- ${warning}`);
}

if (hasFlag("--strict")) {
  failures.push(...warnings);
}

if (failures.length) {
  console.log("\nBlocked:");
  for (const failure of failures) console.log(`- ${failure}`);
  process.exit(1);
}

console.log("\nSynthetic photo pool readiness passed.");
