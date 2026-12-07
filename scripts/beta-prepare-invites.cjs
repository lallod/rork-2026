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
  pnpm beta:prepare-invites
  pnpm beta:prepare-invites -- --intake docs/beta-tester-intake.csv
  pnpm beta:prepare-invites -- --tracker docs/beta-launch-tracker.csv --out-dir docs/beta-launch-package
  pnpm beta:prepare-invites -- --tracker temp-tracker.csv --skip-intake --skip-operator-report

Prepares the private beta invite package for the 10-account launch-test round.
It can apply the real tester intake file first, then builds the dry-run package.

It does not send messages, create users, create invites, create activity, or write database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(root, readArg("--tracker") || "docs/beta-launch-tracker.csv");
const intakePath = path.resolve(root, readArg("--intake") || "docs/beta-tester-intake.csv");
const outDir = path.resolve(root, readArg("--out-dir") || "docs/beta-launch-package");
const operatorReportOutArg = readArg("--operator-report-out");
const operatorReportOutPath = operatorReportOutArg ? path.resolve(root, operatorReportOutArg) : "";
const skipIntake = args.includes("--skip-intake");
const skipOperatorReport = args.includes("--skip-operator-report");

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

if (!fs.existsSync(trackerPath)) {
  console.error(`Tracker file not found: ${trackerPath}`);
  console.error("Create it first with: pnpm beta:tracker-template");
  process.exit(1);
}

if (!skipIntake && fs.existsSync(intakePath)) {
  runStep("apply real tester intake to tracker", "pnpm", [
    "beta:tracker-apply-intake",
    "--tracker",
    trackerPath,
    "--intake",
    intakePath,
    "--out",
    trackerPath,
  ]);
} else if (!skipIntake) {
  console.error(`Private intake file not found: ${intakePath}`);
  console.error("Create it with: pnpm beta:intake-init");
  console.error("Then fill it with 10 real tester emails and consent_confirmed=yes.");
  console.error("If the tracker is already ready, rerun with --skip-intake.");
  process.exit(1);
}

runStep("check tracker before sending", "pnpm", [
  "beta:tracker-check",
  "--file",
  trackerPath,
  "--strict",
  "--pre-send",
]);

runStep("build dry-run invite package", "pnpm", [
  "beta:launch-dry-run",
  "--tracker",
  trackerPath,
  "--out-dir",
  outDir,
]);

if (!skipOperatorReport) {
  const operatorReportArgs = ["launch:operator-report", "--tracker", trackerPath];
  if (operatorReportOutPath) operatorReportArgs.push("--out", operatorReportOutPath);
  runStep("refresh launch operator report", "pnpm", operatorReportArgs);
}

console.log("\nBeta invite package is ready for review.");
console.log(`Package: ${rel(outDir)}`);
console.log(`Send-list: ${rel(path.join(outDir, "beta-send-list.csv"))}`);
console.log(`English messages: ${rel(path.join(outDir, "beta-invite-messages.md"))}`);
console.log(`Norwegian messages: ${rel(path.join(outDir, "beta-invite-messages-no.md"))}`);
if (skipOperatorReport) {
  console.log("Operator report refresh skipped.");
} else if (operatorReportOutPath) {
  console.log(`Operator report: ${rel(operatorReportOutPath)}`);
}
console.log("\nNo Supabase writes were performed.");
console.log("When you are ready to write the same invite codes to Supabase, review the package README first.");
