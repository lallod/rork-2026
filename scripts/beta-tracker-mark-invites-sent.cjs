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
  pnpm beta:tracker-mark-invites-sent -- --send-list beta-send-list.csv
  pnpm beta:tracker-mark-invites-sent -- --tracker docs/beta-launch-tracker.csv --send-list beta-send-list.csv --out docs/beta-launch-tracker.csv --sent-at 2026-07-10

Marks tracker rows as invite_sent=yes after you manually send beta invite messages.
It does not send email, create users, create invites, or write database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(process.cwd(), readArg("--tracker") || readArg("--file") || "docs/beta-launch-tracker.csv");
const sendListPath = path.resolve(process.cwd(), readArg("--send-list") || "beta-send-list.csv");
const outPath = path.resolve(process.cwd(), readArg("--out") || trackerPath);
const sentAt = readArg("--sent-at") || new Date().toISOString().slice(0, 10);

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

function csvString(value) {
  const raw = String(value ?? "");
  if (!/[",\r\n]/.test(raw)) return raw;
  return `"${raw.replace(/"/g, '""')}"`;
}

function readCsv(filePath, label) {
  if (!fs.existsSync(filePath)) {
    console.error(`${label} file not found: ${filePath}`);
    process.exit(1);
  }

  const rows = fs.readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(parseCsvLine);

  return {
    header: rows[0]?.map((column) => column.toLowerCase()) ?? [],
    rows: rows.slice(1),
    rawHeader: rows[0] ?? [],
  };
}

function cell(row, header, column) {
  const index = header.indexOf(column);
  return index === -1 ? "" : String(row[index] ?? "").trim();
}

function setCell(row, header, column, value) {
  const index = header.indexOf(column);
  if (index !== -1) row[index] = value;
}

const tracker = readCsv(trackerPath, "Tracker");
const sendList = readCsv(sendListPath, "Send-list");

for (const column of ["email", "invite_sent", "next_admin_action", "notes"]) {
  if (!tracker.header.includes(column)) {
    console.error(`Tracker is missing required column: ${column}`);
    process.exit(1);
  }
}

if (!sendList.header.includes("email")) {
  console.error("Send-list is missing required column: email");
  process.exit(1);
}

const sentEmails = new Set(sendList.rows.map((row) => cell(row, sendList.header, "email").toLowerCase()).filter(Boolean));
if (sentEmails.size !== sendList.rows.length) {
  console.error("Send-list has missing or duplicate email rows.");
  process.exit(1);
}

let marked = 0;
const missingInTracker = [];

for (const email of sentEmails) {
  const trackerRow = tracker.rows.find((row) => cell(row, tracker.header, "email").toLowerCase() === email);
  if (!trackerRow) {
    missingInTracker.push(email);
    continue;
  }

  setCell(trackerRow, tracker.header, "invite_sent", "yes");
  setCell(trackerRow, tracker.header, "next_admin_action", "Wait for signup, then refresh from Supabase status");

  const currentNotes = cell(trackerRow, tracker.header, "notes");
  const marker = `invite sent ${sentAt}`;
  if (!currentNotes.toLowerCase().includes(marker.toLowerCase())) {
    setCell(trackerRow, tracker.header, "notes", currentNotes ? `${currentNotes}; ${marker}` : marker);
  }

  marked += 1;
}

if (missingInTracker.length) {
  console.error("Send-list contains emails that are not in the tracker:");
  for (const email of missingInTracker) console.error(`- ${email}`);
  process.exit(1);
}

const output = [
  tracker.rawHeader.join(","),
  ...tracker.rows.map((row) => row.map(csvString).join(",")),
].join("\n");

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${output}\n`, "utf8");

console.log(`Marked ${marked} tracker row(s) as invite_sent=yes.`);
console.log(`Wrote tracker: ${outPath}`);
