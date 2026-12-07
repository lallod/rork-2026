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
  pnpm beta:send-list-check -- --send-list beta-send-list.csv
  pnpm beta:send-list-check -- --tracker docs/beta-launch-tracker.csv --send-list beta-send-list.csv --strict

Checks that the beta send-list matches the launch tracker before messages are sent.
It does not send messages, create users, create invites, or write database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(process.cwd(), readArg("--tracker") || readArg("--file") || "docs/beta-launch-tracker.csv");
const sendListPath = path.resolve(process.cwd(), readArg("--send-list") || "beta-send-list.csv");
const strict = args.includes("--strict");

let tracker;
let sendList;
try {
  tracker = readCsv(trackerPath, "Tracker");
  sendList = readCsv(sendListPath, "Send-list");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const failures = [];

for (const column of ["tester_id", "email", "role", "required_actions", "paired_with", "consent_confirmed"]) {
  if (!tracker.header.includes(column)) failures.push(`Tracker is missing required column: ${column}`);
}

for (const column of ["email", "invite_code", "note", "required_actions", "paired_with"]) {
  if (!sendList.header.includes(column)) failures.push(`Send-list is missing required column: ${column}`);
}

if (tracker.rows.length !== 10) failures.push(`Expected 10 tracker rows, found ${tracker.rows.length}.`);
if (sendList.rows.length !== 10) failures.push(`Expected 10 send-list rows, found ${sendList.rows.length}.`);

const trackerByEmail = new Map();
for (const row of tracker.rows) {
  const email = cell(row, tracker.header, "email").toLowerCase();
  const testerId = cell(row, tracker.header, "tester_id");
  const role = cell(row, tracker.header, "role");
  if (trackerByEmail.has(email)) failures.push(`Tracker has duplicate email: ${email}`);
  trackerByEmail.set(email, {
    testerId,
    role,
    note: `${testerId} ${role}`.trim(),
    requiredActions: cell(row, tracker.header, "required_actions"),
    pairedWith: cell(row, tracker.header, "paired_with"),
    consentConfirmed: cell(row, tracker.header, "consent_confirmed"),
  });
}

const seenSendEmails = new Set();
const seenInviteCodes = new Set();
for (const [index, row] of sendList.rows.entries()) {
  const rowNumber = index + 2;
  const email = cell(row, sendList.header, "email").toLowerCase();
  const inviteCode = cell(row, sendList.header, "invite_code");
  const note = cell(row, sendList.header, "note");
  const requiredActions = cell(row, sendList.header, "required_actions");
  const pairedWith = cell(row, sendList.header, "paired_with");
  const trackerRecord = trackerByEmail.get(email);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) failures.push(`Send-list row ${rowNumber}: invalid email.`);
  if (seenSendEmails.has(email)) failures.push(`Send-list row ${rowNumber}: duplicate email ${email}.`);
  seenSendEmails.add(email);
  if (!inviteCode) failures.push(`Send-list row ${rowNumber}: missing invite_code.`);
  if (seenInviteCodes.has(inviteCode)) failures.push(`Send-list row ${rowNumber}: duplicate invite_code ${inviteCode}.`);
  seenInviteCodes.add(inviteCode);
  if (!trackerRecord) {
    failures.push(`Send-list row ${rowNumber}: email not found in tracker: ${email}.`);
    continue;
  }
  if (note !== trackerRecord.note) failures.push(`Send-list row ${rowNumber}: note does not match tracker (${note} != ${trackerRecord.note}).`);
  if (requiredActions !== trackerRecord.requiredActions) failures.push(`Send-list row ${rowNumber}: required_actions does not match tracker.`);
  if (pairedWith !== trackerRecord.pairedWith) failures.push(`Send-list row ${rowNumber}: paired_with does not match tracker.`);
  if (strict && isReservedOrPlaceholderEmail(email)) failures.push(`Send-list row ${rowNumber}: replace placeholder/test email before sending.`);
  if (strict && !isYes(trackerRecord.consentConfirmed)) failures.push(`Send-list row ${rowNumber}: tracker consent_confirmed must be yes before sending.`);
}

for (const email of trackerByEmail.keys()) {
  if (!seenSendEmails.has(email)) failures.push(`Tracker email is missing from send-list: ${email}.`);
}

if (failures.length) {
  console.error("Beta send-list check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`Beta send-list check passed: ${sendList.rows.length} invite row(s) match tracker${strict ? " in strict mode" : ""}.`);
