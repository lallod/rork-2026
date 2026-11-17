#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
const root = process.cwd();

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm beta:apply-invites -- --dry-run
  pnpm beta:apply-invites -- --apply --confirm-real-testers
  pnpm beta:apply-invites -- --send-list docs/beta-launch-package/beta-send-list.csv --tracker docs/beta-launch-tracker.csv

Safely applies the already-reviewed beta invite package to linked Supabase.
It validates the package first and refuses database writes unless both --apply and --confirm-real-testers are provided.

This command does not send messages, create app users, create content, or create activity.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(root, readArg("--tracker") || "docs/beta-launch-tracker.csv");
const packageDir = path.resolve(root, readArg("--package") || "docs/beta-launch-package");
const sendListPath = path.resolve(root, readArg("--send-list") || path.join(packageDir, "beta-send-list.csv"));
const outPath = path.resolve(root, readArg("--out") || sendListPath);
const apply = args.includes("--apply");
const dryRun = args.includes("--dry-run") || !apply;
const confirmedRealTesters = args.includes("--confirm-real-testers");

function rel(filePath) {
  return path.relative(root, filePath).replaceAll(path.sep, "/");
}

function runStep(name, command, stepArgs) {
  console.log(`\n=== ${name} ===`);
  const result = spawnSync(command, stepArgs, {
    cwd: root,
    encoding: "utf8",
    shell: true,
    stdio: "inherit",
  });

  if (result.status !== 0) {
    console.error(`\nStopped at step: ${name}`);
    process.exit(result.status ?? 1);
  }
}

if (!fs.existsSync(sendListPath)) {
  console.error(`Send-list not found: ${sendListPath}`);
  console.error("Build the reviewed package first with: pnpm beta:prepare-invites -- --intake docs/beta-tester-intake.csv");
  process.exit(1);
}

runStep("check beta invite package", "pnpm", [
  "beta:package-check",
  "--tracker",
  trackerPath,
  "--package",
  packageDir,
]);

if (apply && !confirmedRealTesters) {
  console.error("Refusing to write invites to Supabase without --confirm-real-testers.");
  console.error("Only use --confirm-real-testers after the tracker contains 10 real consenting testers.");
  process.exit(1);
}

const importArgs = [
  "beta:invite-import",
  "--file",
  sendListPath,
  "--out",
  outPath,
  "--require-10",
];

if (apply) importArgs.push("--apply");

runStep(dryRun ? "preview invite apply" : "apply invites to linked Supabase", "pnpm", importArgs);

console.log("\nBeta invite apply command completed.");
console.log(`Mode: ${dryRun ? "dry-run" : "apply"}`);
console.log(`Send-list: ${rel(sendListPath)}`);
console.log("\nNext:");
if (dryRun) {
  console.log("Review the dry-run output. To write invites to Supabase, rerun with --apply --confirm-real-testers.");
} else {
  console.log("Send the generated English/Norwegian messages manually, then mark invites sent:");
  console.log(`pnpm beta:tracker-mark-invites-sent -- --tracker ${rel(trackerPath)} --send-list ${rel(sendListPath)} --sent-at YYYY-MM-DD`);
}
