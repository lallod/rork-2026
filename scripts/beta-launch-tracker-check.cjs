#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm beta:tracker-check
  pnpm beta:tracker-check -- --file docs/beta-launch-tracker.csv
  pnpm beta:tracker-check -- --file docs/beta-launch-tracker.csv --strict
  pnpm beta:tracker-check -- --file docs/beta-launch-tracker.csv --strict --pre-send

Checks the real beta launch tracker before the launch-test round.
Use --pre-send when preparing the invite package before messages are sent.
It does not create users, invites, content, activity, or database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(process.cwd(), readArg("--file") || "docs/beta-launch-tracker.csv");
const strict = args.includes("--strict");
const preSend = args.includes("--pre-send");

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === "," && !quoted) {
      values.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }

  values.push(current.trim());
  return values;
}

function isYes(value) {
  return ["yes", "y", "true", "1", "ok"].includes(String(value ?? "").trim().toLowerCase());
}

function isReservedOrPlaceholderEmail(email) {
  const value = String(email ?? "").trim().toLowerCase();
  const domain = value.split("@").pop() ?? "";
  return value.includes("replace-with-real-email")
    || domain === "localhost"
    || domain === "example.com"
    || domain === "example.net"
    || domain === "example.org"
    || domain.endsWith(".localhost")
    || domain.endsWith(".invalid")
    || domain.endsWith(".test")
    || domain.endsWith(".example");
}

if (!fs.existsSync(trackerPath)) {
  console.error(`Tracker file not found: ${trackerPath}`);
  process.exit(1);
}

const rows = fs.readFileSync(trackerPath, "utf8")
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean)
  .map(parseCsvLine);

const header = rows[0]?.map((column) => column.toLowerCase()) ?? [];
const requiredColumns = [
  "tester_id",
  "email",
  "role",
  "required_actions",
  "paired_with",
  "consent_confirmed",
  "invite_sent",
  "signup_done",
  "onboarding_done",
  "photo_uploaded",
  "photo_approved",
  "assigned_actions_done",
  "admin_review_done",
  "next_admin_action",
];

const failures = [];
for (const column of requiredColumns) {
  if (!header.includes(column)) failures.push(`Missing required column: ${column}`);
}

function cell(row, column) {
  const index = header.indexOf(column);
  return index === -1 ? "" : String(row[index] ?? "").trim();
}

const dataRows = rows.slice(1);
if (dataRows.length !== 10) {
  failures.push(`Expected exactly 10 tracker rows, found ${dataRows.length}.`);
}

const records = dataRows.map((row, index) => ({
  rowNumber: index + 2,
  testerId: cell(row, "tester_id"),
  email: cell(row, "email"),
  role: cell(row, "role"),
  requiredActions: cell(row, "required_actions"),
  pairedWith: cell(row, "paired_with"),
  consentConfirmed: cell(row, "consent_confirmed"),
  inviteSent: cell(row, "invite_sent"),
  signupDone: cell(row, "signup_done"),
  onboardingDone: cell(row, "onboarding_done"),
  photoUploaded: cell(row, "photo_uploaded"),
  photoApproved: cell(row, "photo_approved"),
  assignedActionsDone: cell(row, "assigned_actions_done"),
  adminReviewDone: cell(row, "admin_review_done"),
  nextAdminAction: cell(row, "next_admin_action"),
}));

const testerIds = new Set(records.map((record) => record.testerId).filter(Boolean));
const emails = new Set();

for (const record of records) {
  if (!record.testerId) failures.push(`Row ${record.rowNumber}: missing tester_id.`);
  if (!/^QA-\d{2}$/.test(record.testerId)) failures.push(`Row ${record.rowNumber}: tester_id should look like QA-01.`);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)) failures.push(`Row ${record.rowNumber}: invalid email.`);
  if (emails.has(record.email.toLowerCase())) failures.push(`Row ${record.rowNumber}: duplicate email ${record.email}.`);
  emails.add(record.email.toLowerCase());
  if (!record.role) failures.push(`Row ${record.rowNumber}: missing role.`);
  if (!record.requiredActions) failures.push(`Row ${record.rowNumber}: missing required_actions.`);
  if (record.pairedWith && !testerIds.has(record.pairedWith)) failures.push(`Row ${record.rowNumber}: paired_with ${record.pairedWith} does not match a tester_id.`);
  if (strict && isReservedOrPlaceholderEmail(record.email)) failures.push(`Row ${record.rowNumber}: replace placeholder/test email before strict launch check.`);
  if (strict && !isYes(record.consentConfirmed)) failures.push(`Row ${record.rowNumber}: consent_confirmed must be yes before launch.`);
  if (strict && !preSend && !isYes(record.inviteSent)) failures.push(`Row ${record.rowNumber}: invite_sent must be yes after invite delivery.`);
}

if (failures.length) {
  console.error("Beta launch tracker check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`Beta launch tracker check passed: ${records.length} tester rows checked${strict ? " in strict mode" : ""}${preSend ? " before sending invites" : ""}.`);
