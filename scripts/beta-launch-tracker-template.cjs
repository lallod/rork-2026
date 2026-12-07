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
  pnpm beta:tracker-template
  pnpm beta:tracker-template -- --out docs/beta-launch-tracker.csv

Creates a launch operations tracker for the 10 real beta testers.
It does not create users, invites, content, activity, or database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

function csvString(value) {
  const raw = String(value ?? "");
  if (!/[",\r\n]/.test(raw)) return raw;
  return `"${raw.replace(/"/g, '""')}"`;
}

const rows = [
  ["QA-01", "replace-with-real-email-01@example.invalid", "dating flow A", "Complete onboarding, upload approved photo, swipe QA-02, send first match message", "QA-02"],
  ["QA-02", "replace-with-real-email-02@example.invalid", "dating flow B", "Complete onboarding, upload approved photo, swipe QA-01, reply to match message", "QA-01"],
  ["QA-03", "replace-with-real-email-03@example.invalid", "community author", "Complete onboarding, upload approved photo, create two posts and one story", ""],
  ["QA-04", "replace-with-real-email-04@example.invalid", "community responder", "Complete onboarding, upload approved photo, comment on a post, react to a post, answer a question", "QA-03"],
  ["QA-05", "replace-with-real-email-05@example.invalid", "Q&A author", "Complete onboarding, upload approved photo, create one question for QA-04 to answer", "QA-04"],
  ["QA-06", "replace-with-real-email-06@example.invalid", "event organizer", "Complete onboarding, upload approved photo, create one future event for QA-07", "QA-07"],
  ["QA-07", "replace-with-real-email-07@example.invalid", "event attendee", "Complete onboarding, upload approved photo, RSVP to QA-06 event", "QA-06"],
  ["QA-08", "replace-with-real-email-08@example.invalid", "service provider", "Complete onboarding, upload approved photo, create provider profile, service and live listing", "QA-09"],
  ["QA-09", "replace-with-real-email-09@example.invalid", "service customer", "Complete onboarding, upload approved photo, contact QA-08 service and leave review", "QA-08"],
  ["QA-10", "replace-with-real-email-10@example.invalid", "native push and safety QA", "Complete onboarding on real device, enable push, trigger notification, submit agreed safety/report test", ""],
];

const columns = [
  "tester_id",
  "email",
  "tester_name",
  "role",
  "required_actions",
  "paired_with",
  "consent_confirmed",
  "device",
  "os_version",
  "invite_sent",
  "signup_done",
  "onboarding_done",
  "photo_uploaded",
  "photo_approved",
  "assigned_actions_done",
  "admin_review_done",
  "blocked_by",
  "next_admin_action",
  "content_removal_preference",
  "notes",
];

const csv = [
  columns.join(","),
  ...rows.map(([testerId, email, role, requiredActions, pairedWith]) => [
    testerId,
    email,
    "",
    role,
    requiredActions,
    pairedWith,
    "no",
    "",
    "",
    "no",
    "no",
    "no",
    "no",
    "no",
    "no",
    "no",
    "",
    "Send invite and confirm consent",
    "ask before launch",
    "",
  ].map(csvString).join(",")),
].join("\n");

const outPath = path.resolve(process.cwd(), readArg("--out") || "docs/beta-launch-tracker.csv");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${csv}\n`, "utf8");
console.log(`Wrote launch tracker template: ${outPath}`);
