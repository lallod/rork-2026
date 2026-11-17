#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { readCsv } = require("./beta-csv-utils.cjs");

const root = process.cwd();
const tempDir = path.join(root, `.beta-toolchain-check-${Date.now()}`);

function runStep(name, command, args) {
  console.log(`\n=== ${name} ===`);
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: true,
    stdio: "inherit",
  });

  if (result.status !== 0) {
    throw new Error(`Step failed: ${name}`);
  }
}

function runExpectedFailure(name, command, args) {
  console.log(`\n=== ${name} ===`);
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: true,
  });

  if (result.status === 0) {
    throw new Error(`Step should have failed but passed: ${name}`);
  }

  console.log(`Expected failure confirmed: ${name}`);
}

function replaceAll(source, replacements) {
  return replacements.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), source);
}

function readCodes(filePath) {
  const csv = readCsv(filePath, "Send-list");
  const codeIndex = csv.header.indexOf("invite_code");
  const emailIndex = csv.header.indexOf("email");
  if (codeIndex === -1 || emailIndex === -1) throw new Error(`${filePath} is missing email or invite_code.`);
  return new Map(csv.rows.map((row) => [String(row[emailIndex]).toLowerCase(), String(row[codeIndex])]));
}

try {
  fs.mkdirSync(tempDir, { recursive: true });

  const sourceTrackerPath = path.join(root, "docs", "beta-launch-tracker.csv");
  const sourceIntakePath = path.join(root, "docs", "beta-tester-intake-template.csv");
  const intakePath = path.join(tempDir, "intake.csv");
  const trackerPath = path.join(tempDir, "tracker.csv");
  const packageDir = path.join(tempDir, "package");
  const preparedPackageDir = path.join(tempDir, "prepared-package");
  const secondSendListPath = path.join(tempDir, "second-send-list.csv");
  const markedTrackerPath = path.join(tempDir, "tracker-marked.csv");
  const operatorReportPath = path.join(tempDir, "launch-operator-report.md");

  const intakeSource = fs.readFileSync(sourceIntakePath, "utf8");
  const intake = replaceAll(intakeSource, [
    [/replace-with-real-email-10@example\.invalid/g, "tester10@kurdlovebeta.localmail"],
    [/replace-with-real-email-0([1-9])@example\.invalid/g, "tester0$1@kurdlovebeta.localmail"],
    [/,no,ask before launch/g, ",yes,ask before launch"],
  ]);
  fs.writeFileSync(intakePath, intake, "utf8");

  runExpectedFailure("reject placeholder intake template", "pnpm", ["beta:intake-check", "--intake", sourceIntakePath]);
  runStep("apply-invites help", "pnpm", ["beta:apply-invites", "--help"]);
  runStep("check completed intake", "pnpm", ["beta:intake-check", "--intake", intakePath]);
  runStep("apply intake to tracker", "pnpm", ["beta:tracker-apply-intake", "--tracker", sourceTrackerPath, "--intake", intakePath, "--out", trackerPath]);
  runStep("operator report with completed intake", "pnpm", ["launch:operator-report", "--tracker", trackerPath, "--intake", intakePath, "--out", operatorReportPath]);
  runStep("tracker pre-send check", "pnpm", ["beta:tracker-check", "--file", trackerPath, "--strict", "--pre-send"]);
  runStep("next action pre-send", "pnpm", ["beta:next-action", "--tracker", trackerPath]);
  runStep("prepare invites one-command dry run", "pnpm", ["beta:prepare-invites", "--tracker", trackerPath, "--skip-intake", "--skip-operator-report", "--out-dir", preparedPackageDir]);
  runStep("launch dry-run package", "pnpm", ["beta:launch-dry-run", "--tracker", trackerPath, "--out-dir", packageDir]);
  runStep("send-list check", "pnpm", ["beta:send-list-check", "--tracker", trackerPath, "--send-list", path.join(packageDir, "beta-send-list.csv"), "--strict"]);
  runStep("stable invite code re-import", "pnpm", ["beta:invite-import", "--file", path.join(packageDir, "beta-send-list.csv"), "--out", secondSendListPath, "--require-10"]);
  runStep("mark invites sent", "pnpm", ["beta:tracker-mark-invites-sent", "--tracker", trackerPath, "--send-list", path.join(packageDir, "beta-send-list.csv"), "--out", markedTrackerPath, "--sent-at", "2026-07-10"]);
  runStep("post-send local check", "pnpm", ["beta:post-send-check", "--tracker", markedTrackerPath, "--send-list", path.join(packageDir, "beta-send-list.csv")]);
  runStep("post-send tracker check", "pnpm", ["beta:tracker-check", "--file", markedTrackerPath, "--strict"]);

  const firstCodes = readCodes(path.join(packageDir, "beta-send-list.csv"));
  const secondCodes = readCodes(secondSendListPath);
  const mismatches = [];
  for (const [email, code] of firstCodes.entries()) {
    if (secondCodes.get(email) !== code) mismatches.push(email);
  }

  if (mismatches.length) {
    throw new Error(`Invite code values changed after re-import: ${mismatches.join(", ")}`);
  }

  console.log("\nBeta toolchain check passed: intake apply, next-action guidance, dry-run package, send-list validation, stable invite codes, and tracker marking all work without Supabase writes.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Beta toolchain check failed.");
  process.exitCode = 1;
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}
