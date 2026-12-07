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
  pnpm beta:invites-from-tracker
  pnpm beta:invites-from-tracker -- --tracker docs/beta-launch-tracker.csv --out testers.csv
  pnpm beta:invites-from-tracker -- --strict --out testers.csv

Creates a beta invite-import CSV from the launch tracker.
It does not create users, invites, content, activity, or database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(process.cwd(), readArg("--tracker") || readArg("--file") || "docs/beta-launch-tracker.csv");
const outPath = path.resolve(process.cwd(), readArg("--out") || "docs/beta-testers-from-tracker.csv");
const strict = args.includes("--strict");

let tracker;
try {
  tracker = readCsv(trackerPath, "Tracker");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const { header, rows } = tracker;
const failures = [];

for (const column of ["tester_id", "email", "role", "required_actions", "paired_with", "consent_confirmed"]) {
  if (!header.includes(column)) failures.push(`Missing required tracker column: ${column}`);
}

const records = rows.map((row, index) => ({
  rowNumber: index + 2,
  testerId: cell(row, header, "tester_id"),
  email: cell(row, header, "email").toLowerCase(),
  role: cell(row, header, "role"),
  requiredActions: cell(row, header, "required_actions"),
  pairedWith: cell(row, header, "paired_with"),
  consentConfirmed: cell(row, header, "consent_confirmed"),
}));

if (records.length !== 10) failures.push(`Expected exactly 10 tracker rows, found ${records.length}.`);

const seenEmails = new Set();
for (const record of records) {
  if (!/^QA-\d{2}$/.test(record.testerId)) failures.push(`Row ${record.rowNumber}: tester_id should look like QA-01.`);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)) failures.push(`Row ${record.rowNumber}: invalid email.`);
  if (seenEmails.has(record.email)) failures.push(`Row ${record.rowNumber}: duplicate email ${record.email}.`);
  seenEmails.add(record.email);
  if (!record.role) failures.push(`Row ${record.rowNumber}: missing role.`);
  if (!record.requiredActions) failures.push(`Row ${record.rowNumber}: missing required_actions.`);
  if (strict && isReservedOrPlaceholderEmail(record.email)) failures.push(`Row ${record.rowNumber}: replace placeholder/test email before invite export.`);
  if (strict && !isYes(record.consentConfirmed)) failures.push(`Row ${record.rowNumber}: consent_confirmed must be yes before invite export.`);
}

if (failures.length) {
  console.error("Could not create beta invite CSV from tracker:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

const inviteRows = [
  ["email", "note", "required_actions", "paired_with"],
  ...records.map((record) => [
    record.email,
    `${record.testerId} ${record.role}`.trim(),
    record.requiredActions,
    record.pairedWith,
  ]),
];

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${inviteRows.map((row) => row.map(csvString).join(",")).join("\n")}\n`, "utf8");
console.log(`Wrote beta invite CSV from tracker: ${outPath}`);
