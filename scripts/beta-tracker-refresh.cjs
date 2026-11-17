#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
const root = process.cwd();

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm beta:tracker-refresh
  pnpm beta:tracker-refresh -- --file docs/beta-launch-tracker.csv --out docs/beta-launch-tracker-refreshed.csv

Refreshes beta launch tracker status from the linked Supabase beta launch status view.
It does not create users, invites, content, activity, or database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const trackerPath = path.resolve(root, readArg("--file") || "docs/beta-launch-tracker.csv");
const outPath = path.resolve(root, readArg("--out") || "docs/beta-launch-tracker-refreshed.csv");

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

function numberValue(row, key) {
  const value = Number(row[key] ?? 0);
  return Number.isFinite(value) ? value : 0;
}

function booleanValue(value) {
  if (typeof value === "boolean") return value;
  return String(value ?? "").trim().toLowerCase() === "true";
}

function runStatusQuery() {
  const tempDir = fs.mkdtempSync(path.join(root, ".beta-tracker-refresh-"));
  const sqlPath = path.join(tempDir, "status.sql");
  fs.writeFileSync(sqlPath, "select * from public.beta_launch_status();\n", "utf8");

  const result = spawnSync(`supabase db query --linked --file "${sqlPath}"`, {
    cwd: root,
    encoding: "utf8",
    shell: true,
  });

  fs.rmSync(tempDir, { recursive: true, force: true });

  if (result.status !== 0) {
    const detail = [result.error?.message, result.stderr, result.stdout].filter(Boolean).join("\n").trim();
    throw new Error(detail || "Could not query linked Supabase beta launch status.");
  }

  const parsed = JSON.parse(result.stdout);
  return parsed.rows ?? [];
}

if (!fs.existsSync(trackerPath)) {
  console.error(`Tracker file not found: ${trackerPath}`);
  process.exit(1);
}

let statusRows;
try {
  statusRows = runStatusQuery();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not refresh beta tracker.");
  process.exit(1);
}

const csvRows = fs.readFileSync(trackerPath, "utf8")
  .split(/\r?\n/)
  .filter((line) => line.trim().length > 0)
  .map(parseCsvLine);

const columns = csvRows[0] ?? [];
const lowerColumns = columns.map((column) => column.toLowerCase());
const dataRows = csvRows.slice(1);

function columnIndex(column) {
  return lowerColumns.indexOf(column);
}

function setCell(row, column, value) {
  const index = columnIndex(column);
  if (index !== -1) row[index] = value;
}

function cell(row, column) {
  const index = columnIndex(column);
  return index === -1 ? "" : String(row[index] ?? "").trim();
}

const requiredColumns = ["email", "signup_done", "onboarding_done", "photo_approved", "assigned_actions_done", "blocked_by", "next_admin_action"];
const missingColumns = requiredColumns.filter((column) => columnIndex(column) === -1);
if (missingColumns.length) {
  console.error(`Tracker is missing required refresh column(s): ${missingColumns.join(", ")}`);
  process.exit(1);
}

const statusByEmail = new Map(statusRows.map((row) => [String(row.email ?? "").trim().toLowerCase(), row]));
let matched = 0;

const refreshedRows = dataRows.map((row) => {
  const email = cell(row, "email").toLowerCase();
  const status = statusByEmail.get(email);
  if (!status) return row;

  matched += 1;
  const inviteStatus = status.invite_status ?? status.status;
  const signedUp = Boolean(status.user_id) || inviteStatus === "accepted";
  const profileReady = booleanValue(status.profile_ready);
  const onboardingDone = profileReady || Boolean(status.profile_completed_at);
  const photoApproved = numberValue(status, "approved_photos") > 0;
  const nextAction = String(status.next_action ?? "").trim();
  const assignedDone = nextAction.startsWith("Assigned tester baseline complete");

  setCell(row, "signup_done", signedUp ? "yes" : "no");
  setCell(row, "onboarding_done", onboardingDone ? "yes" : "no");
  setCell(row, "photo_approved", photoApproved ? "yes" : "no");
  setCell(row, "assigned_actions_done", assignedDone ? "yes" : "no");
  setCell(row, "blocked_by", assignedDone ? "" : nextAction);
  setCell(row, "next_admin_action", nextAction || cell(row, "next_admin_action"));

  return row;
});

const output = [
  columns.join(","),
  ...refreshedRows.map((row) => row.map(csvString).join(",")),
].join("\n");

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${output}\n`, "utf8");

console.log(`Wrote refreshed beta tracker: ${outPath}`);
console.log(`Matched ${matched}/${dataRows.length} tracker row(s) from Supabase beta launch status.`);
