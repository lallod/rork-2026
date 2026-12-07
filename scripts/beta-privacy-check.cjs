#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const gitignorePath = path.join(root, ".gitignore");

const privatePatterns = [
  "docs/beta-launch-tracker.csv",
  "docs/beta-launch-tracker-refreshed.csv",
  "docs/beta-launch-package/",
  "docs/beta-invite-messages.md",
  "docs/beta-invite-messages-no.md",
  "docs/beta-tracker-report.md",
  "docs/beta-testers-from-tracker.csv",
  "docs/beta-tester-intake.csv",
  "beta-send-list.csv",
  "beta-launch-status.csv",
  "testers.csv",
  ".beta-toolchain-check-*",
  "temp-beta-*",
];

const checkPaths = [
  "docs/beta-launch-tracker.csv",
  "docs/beta-launch-tracker-refreshed.csv",
  "docs/beta-launch-package/beta-send-list.csv",
  "docs/beta-invite-messages.md",
  "docs/beta-invite-messages-no.md",
  "docs/beta-tracker-report.md",
  "docs/beta-testers-from-tracker.csv",
  "docs/beta-tester-intake.csv",
  "beta-send-list.csv",
  "beta-launch-status.csv",
  "testers.csv",
  ".beta-toolchain-check-privacy/tracker.csv",
  "temp-beta-privacy.csv",
];

const failures = [];
let gitignoreLines = [];

if (!fs.existsSync(gitignorePath)) {
  failures.push(".gitignore is missing.");
} else {
  const gitignore = fs.readFileSync(gitignorePath, "utf8");
  gitignoreLines = gitignore.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (const pattern of privatePatterns) {
    if (!gitignoreLines.includes(pattern)) {
      failures.push(`.gitignore is missing private beta pattern: ${pattern}`);
    }
  }
}

function patternMatchesPath(pattern, checkPath) {
  if (pattern.endsWith("/")) return checkPath.startsWith(pattern);
  if (pattern.endsWith("*")) return checkPath.startsWith(pattern.slice(0, -1));
  return pattern === checkPath;
}

for (const checkPath of checkPaths) {
  if (!gitignoreLines.some((pattern) => patternMatchesPath(pattern, checkPath))) {
    failures.push(`.gitignore does not cover private beta path: ${checkPath}`);
  }
}

if (failures.length) {
  console.error("Beta privacy check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`Beta privacy check passed: ${checkPaths.length} private beta paths are covered by .gitignore.`);
