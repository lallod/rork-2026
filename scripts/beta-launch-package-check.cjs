#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { cell, isReservedOrPlaceholderEmail, readCsv } = require("./beta-csv-utils.cjs");

const args = process.argv.slice(2);
const root = process.cwd();

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm beta:package-check
  pnpm beta:package-check -- --tracker docs/beta-launch-tracker.csv --package docs/beta-launch-package

Checks a generated beta launch invite package before invites are applied or messages are sent.
It does not create users, invites, content, activity, database rows, or tracker changes.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(root, readArg("--tracker") || "docs/beta-launch-tracker.csv");
const packageDir = path.resolve(root, readArg("--package") || readArg("--out-dir") || "docs/beta-launch-package");
const sendListPath = path.join(packageDir, "beta-send-list.csv");
const englishMessagesPath = path.join(packageDir, "beta-invite-messages.md");
const norwegianMessagesPath = path.join(packageDir, "beta-invite-messages-no.md");
const trackerReportPath = path.join(packageDir, "beta-tracker-report.md");
const readmePath = path.join(packageDir, "README.md");

function relative(filePath) {
  return path.relative(root, filePath).replaceAll(path.sep, "/");
}

const failures = [];
for (const filePath of [sendListPath, englishMessagesPath, norwegianMessagesPath, trackerReportPath, readmePath]) {
  if (!fs.existsSync(filePath)) failures.push(`Missing package file: ${relative(filePath)}`);
}

if (!fs.existsSync(trackerPath)) {
  failures.push(`Tracker file not found: ${relative(trackerPath)}`);
}

let sendListRows = [];
if (fs.existsSync(sendListPath)) {
  try {
    const sendList = readCsv(sendListPath, "Send-list");
    sendListRows = sendList.rows;
    if (sendListRows.length !== 10) failures.push(`Expected 10 send-list rows, found ${sendListRows.length}.`);
    for (const [index, row] of sendListRows.entries()) {
      const email = cell(row, sendList.header, "email");
      const inviteCode = cell(row, sendList.header, "invite_code");
      if (isReservedOrPlaceholderEmail(email)) failures.push(`Send-list row ${index + 2}: reserved/test email ${email}.`);
      if (!inviteCode) failures.push(`Send-list row ${index + 2}: missing invite_code.`);
    }
  } catch (error) {
    failures.push(error.message);
  }
}

function countMessageSections(filePath) {
  if (!fs.existsSync(filePath)) return 0;
  return fs.readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.startsWith("## "))
    .length;
}

const englishCount = countMessageSections(englishMessagesPath);
const norwegianCount = countMessageSections(norwegianMessagesPath);
if (fs.existsSync(englishMessagesPath) && englishCount !== 10) {
  failures.push(`Expected 10 English invite message sections, found ${englishCount}.`);
}
if (fs.existsSync(norwegianMessagesPath) && norwegianCount !== 10) {
  failures.push(`Expected 10 Norwegian invite message sections, found ${norwegianCount}.`);
}

if (!failures.length) {
  const result = spawnSync("pnpm", [
    "beta:send-list-check",
    "--tracker",
    trackerPath,
    "--send-list",
    sendListPath,
    "--strict",
  ], {
    cwd: root,
    encoding: "utf8",
    shell: true,
    stdio: "inherit",
  });

  if (result.status !== 0) {
    failures.push("Send-list does not match tracker in strict mode.");
  }
}

console.log("KurdLove beta launch package check");
console.log(`- Package: ${relative(packageDir)}`);
console.log(`- Send-list rows: ${sendListRows.length}/10`);
console.log(`- English messages: ${englishCount}/10`);
console.log(`- Norwegian messages: ${norwegianCount}/10`);

if (failures.length) {
  console.error("\nBeta launch package check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("\nBeta launch package check passed.");
console.log("Next:");
console.log(`Review ${relative(readmePath)} before applying invites or sending messages.`);
