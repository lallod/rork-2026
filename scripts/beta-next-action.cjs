#!/usr/bin/env node

const fs = require("node:fs");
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
  pnpm beta:next-action
  pnpm beta:next-action -- --tracker docs/beta-launch-tracker.csv

Prints the next safest launch-test action for the 10-person real beta round.
It does not query Supabase, send messages, create users, or write database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerArg = readArg("--tracker") || "docs/beta-launch-tracker.csv";
const trackerPath = path.resolve(root, trackerArg);
const intakePath = path.resolve(root, "docs/beta-tester-intake.csv");
const defaultSendListPath = path.resolve(root, "beta-send-list.csv");
const packageSendListPath = path.resolve(root, "docs/beta-launch-package/beta-send-list.csv");
const packageMessagesPath = path.resolve(root, "docs/beta-launch-package/beta-invite-messages.md");
const standaloneMessagesPath = path.resolve(root, "docs/beta-invite-messages.md");

function exists(filePath) {
  return fs.existsSync(filePath);
}

function relative(filePath) {
  return path.relative(root, filePath).replaceAll(path.sep, "/");
}

function printSection(title, lines) {
  console.log(`\n${title}`);
  for (const line of lines) console.log(`- ${line}`);
}

function printCommand(command) {
  console.log(`  ${command}`);
}

console.log("KurdLove beta next action");

if (!exists(trackerPath)) {
  printSection("Status", [
    `No tracker found at ${trackerArg}.`,
    "No real tester data has to be used yet.",
  ]);
  printSection("Next action", [
    "Create the private 10-person tracker, then replace placeholders with real consenting testers.",
  ]);
  printCommand("pnpm beta:tracker-template");
  process.exit(0);
}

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
  "photo_uploaded",
  "photo_approved",
  "assigned_actions_done",
  "admin_review_done",
  "blocked_by",
  "next_admin_action",
];

const missingColumns = requiredColumns.filter((column) => !header.includes(column));
if (missingColumns.length) {
  printSection("Status", [`Tracker is missing required column(s): ${missingColumns.join(", ")}.`]);
  printSection("Next action", ["Regenerate the tracker template or add the missing columns before continuing."]);
  printCommand("pnpm beta:tracker-template");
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
  photoUploaded: isYes(cell(row, header, "photo_uploaded")),
  photoApproved: isYes(cell(row, header, "photo_approved")),
  assignedActionsDone: isYes(cell(row, header, "assigned_actions_done")),
  adminReviewDone: isYes(cell(row, header, "admin_review_done")),
  blockedBy: cell(row, header, "blocked_by"),
  nextAdminAction: cell(row, header, "next_admin_action"),
}));

function countBy(predicate) {
  return records.filter(predicate).length;
}

function rowLabel(record) {
  return `${record.testerId || "Tester"} / ${record.email || "(missing email)"}`;
}

function recommendedRowAction(record) {
  if (!record.email || isReservedOrPlaceholderEmail(record.email)) return "Replace placeholder/test email";
  if (!record.consentConfirmed) return "Confirm consent";
  if (!record.inviteSent) return "Send invite message";
  if (!record.signupDone) return "Wait for signup or follow up";
  if (!record.onboardingDone) return "Ask tester to complete onboarding";
  if (!record.photoUploaded) return "Ask tester to upload a real profile photo";
  if (!record.photoApproved) return "Approve photo or resolve photo blocker";
  if (!record.assignedActionsDone) return record.blockedBy || record.nextAdminAction || "Complete assigned launch-test action";
  if (!record.adminReviewDone) return "Complete admin review";
  return "Done";
}

const rowsWithActions = records
  .map((record) => ({ ...record, recommendedAction: recommendedRowAction(record) }))
  .filter((record) => record.recommendedAction !== "Done");

const sendListPath = exists(defaultSendListPath)
  ? defaultSendListPath
  : exists(packageSendListPath)
    ? packageSendListPath
    : "";
const messagesPath = exists(standaloneMessagesPath)
  ? standaloneMessagesPath
  : exists(packageMessagesPath)
    ? packageMessagesPath
    : "";

printSection("Progress", [
  `Tester rows: ${records.length}/10`,
  `Consent confirmed: ${countBy((record) => record.consentConfirmed)}/10`,
  `Invites sent: ${countBy((record) => record.inviteSent)}/10`,
  `Signups: ${countBy((record) => record.signupDone)}/10`,
  `Onboarding done: ${countBy((record) => record.onboardingDone)}/10`,
  `Photos uploaded: ${countBy((record) => record.photoUploaded)}/10`,
  `Photos approved: ${countBy((record) => record.photoApproved)}/10`,
  `Assigned actions done: ${countBy((record) => record.assignedActionsDone)}/10`,
  `Admin review done: ${countBy((record) => record.adminReviewDone)}/10`,
]);

if (records.length !== 10) {
  printSection("Next action", ["Fix the tracker so it contains exactly 10 real beta tester rows."]);
  printCommand(`pnpm beta:tracker-check -- --file ${trackerArg} --strict --pre-send`);
  process.exit(0);
}

const placeholderRows = records.filter((record) => !record.email || isReservedOrPlaceholderEmail(record.email));
if (placeholderRows.length) {
  printSection("Next action", [
    `Collect real tester intake and replace placeholder/test emails for ${placeholderRows.length} tester row(s).`,
    `Private intake file: ${relative(intakePath)}`,
    "Fill the private intake file with 10 real tester emails and consent_confirmed=yes.",
    ...placeholderRows.slice(0, 5).map((record) => rowLabel(record)),
  ]);
  if (!exists(intakePath)) {
    printCommand("pnpm beta:intake-init");
  }
  printCommand("pnpm beta:intake-check -- --intake docs/beta-tester-intake.csv");
  printCommand("pnpm beta:prepare-invites -- --intake docs/beta-tester-intake.csv");
  printCommand(`pnpm beta:tracker-check -- --file ${trackerArg} --strict --pre-send`);
  process.exit(0);
}

const missingConsentRows = records.filter((record) => !record.consentConfirmed);
if (missingConsentRows.length) {
  printSection("Next action", [
    `Confirm consent for ${missingConsentRows.length} tester row(s) before generating launch invites.`,
    ...missingConsentRows.slice(0, 5).map((record) => rowLabel(record)),
  ]);
  printCommand(`pnpm beta:tracker-check -- --file ${trackerArg} --strict --pre-send`);
  process.exit(0);
}

if (!sendListPath) {
  printSection("Next action", ["Build the dry-run package and send-list from the tracker."]);
  printCommand(`pnpm beta:prepare-invites -- --tracker ${trackerArg} --skip-intake --out-dir docs/beta-launch-package`);
  process.exit(0);
}

if (!messagesPath) {
  printSection("Next action", ["Create copy-paste invite messages from the send-list, then send them manually."]);
  printCommand(`pnpm beta:invite-messages -- --file ${relative(sendListPath)} --out docs/beta-invite-messages.md`);
  process.exit(0);
}

const unsentRows = records.filter((record) => !record.inviteSent);
if (unsentRows.length) {
  printSection("Next action", [
    `Review the invite package, send invite messages manually, then mark ${unsentRows.length} invite(s) as sent in the tracker.`,
    `Send-list: ${relative(sendListPath)}`,
    `Messages: ${relative(messagesPath)}`,
  ]);
  printCommand(`pnpm beta:package-check -- --tracker ${trackerArg} --package docs/beta-launch-package`);
  printCommand(`pnpm beta:send-list-check -- --tracker ${trackerArg} --send-list ${relative(sendListPath)} --strict`);
  printCommand(`pnpm beta:tracker-mark-invites-sent -- --tracker ${trackerArg} --send-list ${relative(sendListPath)} --sent-at YYYY-MM-DD`);
  printCommand(`pnpm beta:post-send-check -- --tracker ${trackerArg} --send-list ${relative(sendListPath)}`);
  process.exit(0);
}

const waitingForSignupRows = records.filter((record) => !record.signupDone);
if (waitingForSignupRows.length) {
  printSection("Next action", [
    `Verify sent invite tracking, follow up ${waitingForSignupRows.length} tester(s) who have not signed up yet, then refresh tracker status from Supabase.`,
    ...waitingForSignupRows.slice(0, 5).map((record) => rowLabel(record)),
  ]);
  printCommand(`pnpm beta:post-send-check -- --tracker ${trackerArg} --send-list ${relative(sendListPath)}`);
  printCommand(`pnpm beta:tracker-refresh -- --file ${trackerArg} --out docs/beta-launch-tracker-refreshed.csv`);
  process.exit(0);
}

const waitingForOnboardingRows = records.filter((record) => !record.onboardingDone);
if (waitingForOnboardingRows.length) {
  printSection("Next action", [
    `Guide ${waitingForOnboardingRows.length} tester(s) through onboarding with real profile data.`,
    ...waitingForOnboardingRows.slice(0, 5).map((record) => rowLabel(record)),
  ]);
  printCommand(`pnpm beta:tracker-refresh -- --file ${trackerArg} --out docs/beta-launch-tracker-refreshed.csv`);
  process.exit(0);
}

const waitingForPhotoRows = records.filter((record) => !record.photoUploaded || !record.photoApproved);
if (waitingForPhotoRows.length) {
  printSection("Next action", [
    `Resolve profile photo upload/approval for ${waitingForPhotoRows.length} tester(s).`,
    ...waitingForPhotoRows.slice(0, 5).map((record) => `${rowLabel(record)}: ${record.photoUploaded ? "approve photo" : "upload real photo"}`),
  ]);
  printCommand("Open admin photo review, then re-run production readiness.");
  process.exit(0);
}

const waitingForActionsRows = records.filter((record) => !record.assignedActionsDone);
if (waitingForActionsRows.length) {
  printSection("Next action", [
    `Complete assigned launch-test activity for ${waitingForActionsRows.length} tester(s).`,
    ...waitingForActionsRows.slice(0, 5).map((record) => `${rowLabel(record)}: ${record.recommendedAction}`),
  ]);
  printCommand(`pnpm beta:tracker-report -- --file ${trackerArg} --out docs/beta-tracker-report.md`);
  process.exit(0);
}

const waitingForReviewRows = records.filter((record) => !record.adminReviewDone);
if (waitingForReviewRows.length) {
  printSection("Next action", [
    `Complete admin moderation/review for ${waitingForReviewRows.length} tester row(s).`,
    ...waitingForReviewRows.slice(0, 5).map((record) => rowLabel(record)),
  ]);
  printCommand("Open admin Real data readiness and Real Tester Round, then approve/review pending real content.");
  process.exit(0);
}

printSection("Next action", [
  "Tracker looks complete. Re-run the production launch gate and review any remaining real-data blockers.",
]);
printCommand("pnpm production:check");
