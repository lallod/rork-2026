#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { cell, csvString, isReservedOrPlaceholderEmail, isYes, readCsv } = require("./beta-csv-utils.cjs");

const args = process.argv.slice(2);

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm beta:tracker-apply-intake -- --intake docs/beta-tester-intake.csv
  pnpm beta:tracker-apply-intake -- --intake docs/beta-tester-intake.csv --out docs/beta-launch-tracker.csv
  pnpm beta:tracker-apply-intake -- --intake docs/beta-tester-intake.csv --allow-pending-consent

Applies real beta tester intake data to the private launch tracker.
It does not create users, invites, content, activity, or database rows.

By default it rejects placeholder emails and requires consent_confirmed=yes for all 10 testers.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(process.cwd(), readArg("--tracker") || "docs/beta-launch-tracker.csv");
const intakePath = path.resolve(process.cwd(), readArg("--intake") || "docs/beta-tester-intake.csv");
const outPath = path.resolve(process.cwd(), readArg("--out") || "docs/beta-launch-tracker.updated.csv");
const allowPendingConsent = args.includes("--allow-pending-consent");

function requireColumns(label, header, columns, failures) {
  for (const column of columns) {
    if (!header.includes(column)) failures.push(`${label}: missing required column: ${column}`);
  }
}

let tracker;
let intake;
try {
  tracker = readCsv(trackerPath, "Tracker");
  intake = readCsv(intakePath, "Intake");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const failures = [];
requireColumns("Tracker", tracker.header, [
  "tester_id",
  "email",
  "tester_name",
  "consent_confirmed",
  "device",
  "os_version",
  "invite_sent",
  "next_admin_action",
  "content_removal_preference",
  "notes",
], failures);
requireColumns("Intake", intake.header, [
  "tester_id",
  "email",
  "consent_confirmed",
  "content_removal_preference",
], failures);

const trackerRowsByTesterId = new Map();
for (const row of tracker.rows) {
  const testerId = cell(row, tracker.header, "tester_id");
  if (testerId) trackerRowsByTesterId.set(testerId, row);
}

if (tracker.rows.length !== 10) failures.push(`Tracker: expected exactly 10 rows, found ${tracker.rows.length}.`);
if (intake.rows.length !== 10) failures.push(`Intake: expected exactly 10 rows, found ${intake.rows.length}.`);

const intakeRecords = intake.rows.map((row, index) => ({
  rowNumber: index + 2,
  testerId: cell(row, intake.header, "tester_id"),
  email: cell(row, intake.header, "email").toLowerCase(),
  testerName: cell(row, intake.header, "tester_name"),
  device: cell(row, intake.header, "device"),
  osVersion: cell(row, intake.header, "os_version"),
  consentConfirmed: cell(row, intake.header, "consent_confirmed"),
  contentRemovalPreference: cell(row, intake.header, "content_removal_preference") || "ask before launch",
  notes: cell(row, intake.header, "notes"),
}));

const seenTesterIds = new Set();
const seenEmails = new Set();

for (const record of intakeRecords) {
  if (!/^QA-\d{2}$/.test(record.testerId)) failures.push(`Intake row ${record.rowNumber}: tester_id should look like QA-01.`);
  if (seenTesterIds.has(record.testerId)) failures.push(`Intake row ${record.rowNumber}: duplicate tester_id ${record.testerId}.`);
  seenTesterIds.add(record.testerId);

  if (!trackerRowsByTesterId.has(record.testerId)) failures.push(`Intake row ${record.rowNumber}: tester_id ${record.testerId} does not exist in tracker.`);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)) failures.push(`Intake row ${record.rowNumber}: invalid email.`);
  if (isReservedOrPlaceholderEmail(record.email)) failures.push(`Intake row ${record.rowNumber}: replace placeholder/test email before applying intake.`);
  if (seenEmails.has(record.email)) failures.push(`Intake row ${record.rowNumber}: duplicate email ${record.email}.`);
  seenEmails.add(record.email);

  if (!allowPendingConsent && !isYes(record.consentConfirmed)) {
    failures.push(`Intake row ${record.rowNumber}: consent_confirmed must be yes before applying intake.`);
  }

  if (!["ask before launch", "keep for launch", "remove before launch"].includes(record.contentRemovalPreference.toLowerCase())) {
    failures.push(`Intake row ${record.rowNumber}: content_removal_preference must be ask before launch, keep for launch, or remove before launch.`);
  }
}

for (const testerId of trackerRowsByTesterId.keys()) {
  if (!seenTesterIds.has(testerId)) failures.push(`Intake: missing tester_id ${testerId}.`);
}

if (failures.length) {
  console.error("Could not apply beta tester intake:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

function setCell(row, header, column, value) {
  const index = header.indexOf(column);
  if (index !== -1) row[index] = value;
}

function appendNote(existing, next) {
  if (!next) return existing;
  if (!existing) return next;
  if (existing.includes(next)) return existing;
  return `${existing} | ${next}`;
}

for (const record of intakeRecords) {
  const row = trackerRowsByTesterId.get(record.testerId);
  const inviteSent = cell(row, tracker.header, "invite_sent");
  const existingNotes = cell(row, tracker.header, "notes");

  setCell(row, tracker.header, "email", record.email);
  setCell(row, tracker.header, "tester_name", record.testerName);
  setCell(row, tracker.header, "consent_confirmed", isYes(record.consentConfirmed) ? "yes" : "no");
  setCell(row, tracker.header, "device", record.device);
  setCell(row, tracker.header, "os_version", record.osVersion);
  setCell(row, tracker.header, "content_removal_preference", record.contentRemovalPreference.toLowerCase());
  setCell(row, tracker.header, "notes", appendNote(existingNotes, record.notes));
  setCell(row, tracker.header, "next_admin_action", isYes(inviteSent) ? "Confirm signup and onboarding" : "Send invite message");
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
const output = [
  tracker.rawHeader,
  ...tracker.rows,
].map((row) => row.map(csvString).join(",")).join("\n");
fs.writeFileSync(outPath, `${output}\n`, "utf8");

console.log(`Applied ${intakeRecords.length} beta tester intake row(s).`);
console.log(`Wrote updated tracker: ${outPath}`);
console.log("Next check:");
console.log(`pnpm beta:tracker-check -- --file ${path.relative(process.cwd(), outPath)} --strict --pre-send`);
