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
  pnpm beta:round-template
  pnpm beta:round-template -- --out testers.csv

Creates a 10-person launch-test CSV template. Replace every placeholder email with a real consenting tester email before import.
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
  ["replace-with-real-email-01@example.invalid", "QA-01 dating flow A", "Complete onboarding, upload approved photo, swipe QA-02, send first match message", "QA-02"],
  ["replace-with-real-email-02@example.invalid", "QA-02 dating flow B", "Complete onboarding, upload approved photo, swipe QA-01, reply to match message", "QA-01"],
  ["replace-with-real-email-03@example.invalid", "QA-03 community author", "Complete onboarding, upload approved photo, create two posts and one story", ""],
  ["replace-with-real-email-04@example.invalid", "QA-04 community responder", "Complete onboarding, upload approved photo, comment on a post, react to a post, answer a question", "QA-03"],
  ["replace-with-real-email-05@example.invalid", "QA-05 Q&A author", "Complete onboarding, upload approved photo, create one question for QA-04 to answer", "QA-04"],
  ["replace-with-real-email-06@example.invalid", "QA-06 event organizer", "Complete onboarding, upload approved photo, create one future event for QA-07", "QA-07"],
  ["replace-with-real-email-07@example.invalid", "QA-07 event attendee", "Complete onboarding, upload approved photo, RSVP to QA-06 event", "QA-06"],
  ["replace-with-real-email-08@example.invalid", "QA-08 service provider", "Complete onboarding, upload approved photo, create provider profile, service and live listing", "QA-09"],
  ["replace-with-real-email-09@example.invalid", "QA-09 service customer", "Complete onboarding, upload approved photo, contact QA-08 service and leave review", "QA-08"],
  ["replace-with-real-email-10@example.invalid", "QA-10 native push and safety QA", "Complete onboarding on real device, enable push, trigger notification, submit agreed safety/report test", ""],
];

const columns = ["email", "note", "required_actions", "paired_with"];
const csv = [
  columns.join(","),
  ...rows.map((row) => row.map(csvString).join(",")),
].join("\n");

const outPath = path.resolve(process.cwd(), readArg("--out") || "docs/beta-testers-template.csv");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${csv}\n`, "utf8");
console.log(`Wrote launch-test round template: ${outPath}`);
