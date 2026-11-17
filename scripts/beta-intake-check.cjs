#!/usr/bin/env node

const path = require("node:path");
const { cell, isReservedOrPlaceholderEmail, isYes, readCsv } = require("./beta-csv-utils.cjs");

const args = process.argv.slice(2);

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm beta:intake-check
  pnpm beta:intake-check -- --intake docs/beta-tester-intake.csv
  pnpm beta:intake-check -- --allow-pending-consent

Checks the private beta tester intake CSV before it is applied to the launch tracker.
It does not create users, invites, content, activity, database rows, or tracker changes.

By default it rejects placeholder emails and requires consent_confirmed=yes for all 10 testers.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const intakePath = path.resolve(process.cwd(), readArg("--intake") || "docs/beta-tester-intake.csv");
const allowPendingConsent = args.includes("--allow-pending-consent");

let intake;
try {
  intake = readCsv(intakePath, "Intake");
} catch (error) {
  console.error(error.message);
  console.error("Create the private intake file with: pnpm beta:intake-init");
  process.exit(1);
}

const requiredColumns = [
  "tester_id",
  "email",
  "tester_name",
  "device",
  "os_version",
  "consent_confirmed",
  "content_removal_preference",
  "notes",
];

const failures = [];
for (const column of requiredColumns) {
  if (!intake.header.includes(column)) failures.push(`Missing required column: ${column}`);
}

const records = intake.rows.map((row, index) => ({
  rowNumber: index + 2,
  testerId: cell(row, intake.header, "tester_id"),
  email: cell(row, intake.header, "email").toLowerCase(),
  consentConfirmed: cell(row, intake.header, "consent_confirmed"),
  contentRemovalPreference: cell(row, intake.header, "content_removal_preference").toLowerCase(),
  device: cell(row, intake.header, "device"),
  osVersion: cell(row, intake.header, "os_version"),
}));

if (records.length !== 10) failures.push(`Expected exactly 10 intake rows, found ${records.length}.`);

const seenTesterIds = new Set();
const seenEmails = new Set();
let consentCount = 0;
let deviceCount = 0;

for (const record of records) {
  if (!/^QA-\d{2}$/.test(record.testerId)) failures.push(`Row ${record.rowNumber}: tester_id should look like QA-01.`);
  if (seenTesterIds.has(record.testerId)) failures.push(`Row ${record.rowNumber}: duplicate tester_id ${record.testerId}.`);
  seenTesterIds.add(record.testerId);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)) failures.push(`Row ${record.rowNumber}: invalid email.`);
  if (isReservedOrPlaceholderEmail(record.email)) failures.push(`Row ${record.rowNumber}: replace placeholder/test email before launch intake.`);
  if (seenEmails.has(record.email)) failures.push(`Row ${record.rowNumber}: duplicate email ${record.email}.`);
  seenEmails.add(record.email);

  if (isYes(record.consentConfirmed)) consentCount += 1;
  if (!allowPendingConsent && !isYes(record.consentConfirmed)) {
    failures.push(`Row ${record.rowNumber}: consent_confirmed must be yes.`);
  }

  if (record.device || record.osVersion) deviceCount += 1;

  if (!["ask before launch", "keep for launch", "remove before launch"].includes(record.contentRemovalPreference)) {
    failures.push(`Row ${record.rowNumber}: content_removal_preference must be ask before launch, keep for launch, or remove before launch.`);
  }
}

console.log("KurdLove beta intake check");
console.log(`- Intake rows: ${records.length}/10`);
console.log(`- Consent confirmed: ${consentCount}/10`);
console.log(`- Device/OS noted: ${deviceCount}/10`);

if (failures.length) {
  console.error("\nBeta tester intake check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("\nBeta tester intake check passed.");
console.log("Next:");
console.log("pnpm beta:prepare-invites -- --intake docs/beta-tester-intake.csv");
