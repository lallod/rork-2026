#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { cell, isReservedOrPlaceholderEmail, isYes, readCsv } = require("./beta-csv-utils.cjs");

const args = process.argv.slice(2);
const root = process.cwd();

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm beta:post-send-check
  pnpm beta:post-send-check -- --tracker docs/beta-launch-tracker.csv --send-list docs/beta-launch-package/beta-send-list.csv

Checks local beta tracker state after invite messages have been manually sent and marked.
It does not send messages, create users, create invites, create activity, query Supabase, or write files.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(root, readArg("--tracker") || readArg("--file") || "docs/beta-launch-tracker.csv");
const sendListPath = path.resolve(root, readArg("--send-list") || "docs/beta-launch-package/beta-send-list.csv");
const packageDir = path.resolve(root, readArg("--package") || path.dirname(sendListPath));

const failures = [];

let tracker;
let sendList;
try {
  tracker = readCsv(trackerPath, "Tracker");
  sendList = readCsv(sendListPath, "Send-list");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

for (const column of ["tester_id", "email", "consent_confirmed", "invite_sent", "signup_done"]) {
  if (!tracker.header.includes(column)) failures.push(`Tracker is missing required column: ${column}`);
}
for (const column of ["email", "invite_code"]) {
  if (!sendList.header.includes(column)) failures.push(`Send-list is missing required column: ${column}`);
}

const trackerRecords = tracker.rows.map((row, index) => ({
  rowNumber: index + 2,
  testerId: cell(row, tracker.header, "tester_id"),
  email: cell(row, tracker.header, "email").toLowerCase(),
  consentConfirmed: isYes(cell(row, tracker.header, "consent_confirmed")),
  inviteSent: isYes(cell(row, tracker.header, "invite_sent")),
  signupDone: isYes(cell(row, tracker.header, "signup_done")),
}));

const sendEmails = new Set(sendList.rows.map((row) => cell(row, sendList.header, "email").toLowerCase()).filter(Boolean));

if (trackerRecords.length !== 10) failures.push(`Expected 10 tracker rows, found ${trackerRecords.length}.`);
if (sendEmails.size !== 10) failures.push(`Expected 10 unique send-list emails, found ${sendEmails.size}.`);

let inviteSentCount = 0;
let signupCount = 0;

for (const record of trackerRecords) {
  if (!record.email || isReservedOrPlaceholderEmail(record.email)) failures.push(`Tracker row ${record.rowNumber}: reserved/test email.`);
  if (!record.consentConfirmed) failures.push(`Tracker row ${record.rowNumber}: consent_confirmed must be yes.`);
  if (!sendEmails.has(record.email)) failures.push(`Tracker row ${record.rowNumber}: email missing from send-list.`);
  if (!record.inviteSent) failures.push(`Tracker row ${record.rowNumber}: invite_sent must be yes after messages are sent.`);
  if (record.inviteSent) inviteSentCount += 1;
  if (record.signupDone) signupCount += 1;
}

if (!failures.length) {
  const sendListCheck = spawnSync("pnpm", [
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

  if (sendListCheck.status !== 0) failures.push("Send-list does not match tracker in strict mode.");
}

console.log("KurdLove beta post-send check");
console.log(`- Tracker rows: ${trackerRecords.length}/10`);
console.log(`- Send-list emails: ${sendEmails.size}/10`);
console.log(`- Invites marked sent: ${inviteSentCount}/10`);
console.log(`- Signups already done: ${signupCount}/10`);

if (failures.length) {
  console.error("\nBeta post-send check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("\nBeta post-send check passed.");
console.log("Next:");
console.log("Wait for tester signups, then run:");
console.log("pnpm beta:tracker-refresh -- --file docs/beta-launch-tracker.csv --out docs/beta-launch-tracker-refreshed.csv");
