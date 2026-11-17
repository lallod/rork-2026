#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { cell, isReservedOrPlaceholderEmail, isYes, readCsv } = require("./beta-csv-utils.cjs");

const args = process.argv.slice(2);

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm beta:tracker-report
  pnpm beta:tracker-report -- --file docs/beta-launch-tracker.csv
  pnpm beta:tracker-report -- --file docs/beta-launch-tracker.csv --out docs/beta-tracker-report.md

Summarizes the local beta launch tracker. It does not query Supabase, send messages, or write database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(process.cwd(), readArg("--file") || "docs/beta-launch-tracker.csv");
const outArg = readArg("--out");

let tracker;
try {
  tracker = readCsv(trackerPath, "Tracker");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const { header, rows: dataRows } = tracker;
const requiredColumns = [
  "tester_id",
  "email",
  "role",
  "consent_confirmed",
  "invite_sent",
  "signup_done",
  "onboarding_done",
  "photo_approved",
  "assigned_actions_done",
  "admin_review_done",
  "blocked_by",
  "next_admin_action",
];

const missingColumns = requiredColumns.filter((column) => !header.includes(column));
if (missingColumns.length) {
  console.error(`Tracker is missing required column(s): ${missingColumns.join(", ")}`);
  process.exit(1);
}

const records = dataRows.map((row) => ({
  testerId: cell(row, header, "tester_id"),
  email: cell(row, header, "email"),
  role: cell(row, header, "role"),
  consentConfirmed: isYes(cell(row, header, "consent_confirmed")),
  inviteSent: isYes(cell(row, header, "invite_sent")),
  signupDone: isYes(cell(row, header, "signup_done")),
  onboardingDone: isYes(cell(row, header, "onboarding_done")),
  photoApproved: isYes(cell(row, header, "photo_approved")),
  assignedActionsDone: isYes(cell(row, header, "assigned_actions_done")),
  adminReviewDone: isYes(cell(row, header, "admin_review_done")),
  blockedBy: cell(row, header, "blocked_by"),
  nextAdminAction: cell(row, header, "next_admin_action"),
}));

function countBy(predicate) {
  return records.filter(predicate).length;
}

function recommendedAction(record) {
  if (isReservedOrPlaceholderEmail(record.email)) return "Replace placeholder/test email";
  if (!record.consentConfirmed) return "Confirm consent";
  if (!record.inviteSent) return "Send invite message";
  if (!record.signupDone) return "Wait for signup or follow up";
  if (!record.onboardingDone) return "Ask tester to complete onboarding";
  if (!record.photoApproved) return "Approve profile photo or ask tester to upload one";
  if (!record.assignedActionsDone) return record.blockedBy || record.nextAdminAction || "Complete assigned action";
  if (!record.adminReviewDone) return "Complete admin review";
  return "Done";
}

const blockers = records
  .map((record) => ({ ...record, recommendedAction: recommendedAction(record) }))
  .filter((record) => record.recommendedAction !== "Done");

const summaryLines = [
  `Tester rows: ${records.length}/10`,
  `Consent confirmed: ${countBy((record) => record.consentConfirmed)}/10`,
  `Invites sent: ${countBy((record) => record.inviteSent)}/10`,
  `Signups: ${countBy((record) => record.signupDone)}/10`,
  `Onboarding done: ${countBy((record) => record.onboardingDone)}/10`,
  `Photos approved: ${countBy((record) => record.photoApproved)}/10`,
  `Assigned actions done: ${countBy((record) => record.assignedActionsDone)}/10`,
  `Admin review done: ${countBy((record) => record.adminReviewDone)}/10`,
  `Open tracker actions: ${blockers.length}`,
];

console.log("KurdLove beta tracker report");
for (const line of summaryLines) console.log(`- ${line}`);

if (blockers.length) {
  console.log("\nNext tracker actions:");
  for (const blocker of blockers) {
    console.log(`- ${blocker.testerId || "Tester"} / ${blocker.email}: ${blocker.recommendedAction}`);
  }
}

if (outArg) {
  const outPath = path.resolve(process.cwd(), outArg);
  const markdown = [
    "# KurdLove Beta Tracker Report",
    "",
    `Generated: ${new Date().toISOString()}`,
    "",
    "## Summary",
    "",
    ...summaryLines.map((line) => `- ${line}`),
    "",
    "## Next Actions",
    "",
    blockers.length
      ? "| Tester | Email | Role | Next action |\n| --- | --- | --- | --- |\n" + blockers.map((record) => `| ${record.testerId} | ${record.email} | ${record.role} | ${record.recommendedAction} |`).join("\n")
      : "_No open tracker actions._",
    "",
  ].join("\n");

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, markdown, "utf8");
  console.log(`\nWrote beta tracker report: ${outPath}`);
}
