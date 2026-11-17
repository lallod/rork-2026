#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const gitignorePath = path.join(root, ".gitignore");
const failures = [];
const warnings = [];

const requiredIgnorePatterns = [
  ".next",
  ".admin-next-build.lock",
  ".next-admin-live",
  ".next-admin-smoke",
  ".next-admin-pages",
  ".turbo",
  "dist",
  "build",
  "coverage",
  "artifacts/",
  "tmp/",
  "*.log",
  "*.tsbuildinfo",
  ".env",
  ".env.*",
  "docs/beta-launch-tracker.csv",
  "docs/beta-launch-tracker-refreshed.csv",
  "docs/beta-launch-package/",
  "docs/beta-invite-messages.md",
  "docs/beta-tracker-report.md",
  "docs/beta-testers-from-tracker.csv",
  "beta-send-list.csv",
  "beta-launch-status.csv",
  "testers.csv",
  ".beta-toolchain-check-*",
  "temp-beta-*",
];

const forbiddenTrackedPatterns = [
  ".next/",
  ".next-admin-live/",
  ".next-admin-smoke/",
  ".next-admin-pages/",
  ".turbo/",
  "dist/",
  "build/",
  "coverage/",
  "artifacts/",
  "tmp/",
  ".admin-next-build.lock/",
  "docs/beta-launch-tracker.csv",
  "docs/beta-launch-tracker-refreshed.csv",
  "docs/beta-launch-package/",
  "docs/beta-invite-messages.md",
  "docs/beta-tracker-report.md",
  "docs/beta-testers-from-tracker.csv",
  "beta-send-list.csv",
  "beta-launch-status.csv",
  "testers.csv",
  ".beta-toolchain-check-",
  "temp-beta-",
];

function normalizePath(value) {
  return String(value ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
}

function pathMatchesPattern(filePath, pattern) {
  const normalized = normalizePath(filePath);
  const expected = normalizePath(pattern);
  if (expected.endsWith("/")) {
    const dir = expected.slice(0, -1);
    return normalized === dir || normalized.startsWith(expected) || normalized.includes(`/${expected}`);
  }
  if (expected.endsWith("-")) {
    return normalized.startsWith(expected) || normalized.includes(`/${expected}`);
  }
  if (expected.includes("/")) return normalized === expected || normalized.startsWith(`${expected}/`);
  return normalized === expected || normalized.startsWith(`${expected}/`) || normalized.includes(`/${expected}/`);
}

function git(args) {
  return spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    shell: true,
  });
}

let gitignoreLines = [];
if (!fs.existsSync(gitignorePath)) {
  failures.push(".gitignore is missing.");
} else {
  gitignoreLines = fs.readFileSync(gitignorePath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));

  for (const pattern of requiredIgnorePatterns) {
    if (!gitignoreLines.includes(pattern)) {
      failures.push(`.gitignore is missing release housekeeping pattern: ${pattern}`);
    }
  }
}

const trackedResult = git(["ls-files"]);
if (trackedResult.status !== 0) {
  warnings.push("Could not inspect tracked files with git ls-files in this environment.");
  if (trackedResult.error?.message) warnings.push(trackedResult.error.message);
  if (trackedResult.stderr?.trim()) warnings.push(trackedResult.stderr.trim());
} else {
  const trackedFiles = trackedResult.stdout.split(/\r?\n/).map(normalizePath).filter(Boolean);
  const forbiddenTrackedFiles = trackedFiles.filter((filePath) =>
    forbiddenTrackedPatterns.some((pattern) => pathMatchesPattern(filePath, pattern)),
  );
  if (forbiddenTrackedFiles.length) {
    failures.push("Release housekeeping found generated/private files tracked by Git:");
    for (const filePath of forbiddenTrackedFiles.slice(0, 25)) failures.push(`tracked: ${filePath}`);
    if (forbiddenTrackedFiles.length > 25) failures.push(`...and ${forbiddenTrackedFiles.length - 25} more tracked file(s).`);
  }
}

const statusResult = git(["status", "--short"]);
if (statusResult.status !== 0) {
  warnings.push("Could not inspect working tree status.");
  if (statusResult.error?.message) warnings.push(statusResult.error.message);
  if (statusResult.stderr?.trim()) warnings.push(statusResult.stderr.trim());
} else {
  const visiblePrivateOutputs = statusResult.stdout
    .split(/\r?\n/)
    .map((line) => normalizePath(line.slice(3).trim()))
    .filter(Boolean)
    .filter((filePath) => forbiddenTrackedPatterns.some((pattern) => pathMatchesPattern(filePath, pattern)));

  if (visiblePrivateOutputs.length) {
    failures.push("Release housekeeping found private/generated outputs visible in git status:");
    for (const filePath of visiblePrivateOutputs.slice(0, 25)) failures.push(`visible: ${filePath}`);
    if (visiblePrivateOutputs.length > 25) failures.push(`...and ${visiblePrivateOutputs.length - 25} more visible file(s).`);
  }
}

for (const buildDir of [".next-admin-live", ".next-admin-smoke", ".admin-next-build.lock"]) {
  const fullPath = path.join(root, buildDir);
  if (fs.existsSync(fullPath)) {
    warnings.push(`${buildDir} exists locally. That is okay if no admin build is running, but do not commit it.`);
  }
}

if (failures.length) {
  console.error("Release housekeeping check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Release housekeeping check passed: private beta outputs and generated build directories are protected from release commits.");
for (const warning of warnings) console.log(`Warning: ${warning}`);
