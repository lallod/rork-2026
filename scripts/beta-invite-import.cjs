#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const args = process.argv.slice(2);

function printHelp() {
  console.log(`Usage:
  pnpm beta:invite-import -- --file testers.csv
  pnpm beta:invite-import -- --file testers.csv --out beta-send-list.csv
  pnpm beta:invite-import -- --file testers.csv --require-10
  pnpm beta:invite-import -- --file testers.csv --out beta-send-list.csv --require-10 --apply

CSV format:
  email,note,required_actions,paired_with
  tester@example.com,QA-01 dating flow A,"Complete onboarding, upload photo, swipe QA-02",QA-02

Optional CSV format after a dry run:
  email,invite_code,note,required_actions,paired_with
  tester@example.com,KL-1234-ABCD,QA-01 dating flow A,"Complete onboarding, upload photo, swipe QA-02",QA-02

Notes:
  - This creates invite records only. It does not create accounts, profiles, messages, matches, posts, or fake activity.
  - It writes a send-list CSV with invite codes for the launch team.
  - If the CSV already has invite_code values, those codes are reused.
  - Use --require-10 for the production launch-test round so partial CSVs cannot be applied by mistake.
  - --apply requires --require-10 and rejects reserved/test email domains.
  - Without --apply it writes preview files and does not touch Supabase.
`);
}

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const csvPath = readArg("--file");
const sendListArg = readArg("--out");
const shouldApply = args.includes("--apply");
const requireTen = args.includes("--require-10");

if (!csvPath) {
  printHelp();
  process.exit(1);
}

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

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function sqlJsonb(value) {
  return `${sqlString(JSON.stringify(value))}::jsonb`;
}

function csvString(value) {
  const raw = String(value ?? "");
  if (!/[",\r\n]/.test(raw)) return raw;
  return `"${raw.replace(/"/g, '""')}"`;
}

function inviteCodeFor(email) {
  const digest = crypto.createHash("sha256").update(`${email}:${Date.now()}:${crypto.randomUUID()}`).digest("hex");
  return `KL-${digest.slice(0, 4)}-${digest.slice(4, 8)}`.toUpperCase();
}

function normalizeInviteCode(value) {
  return String(value ?? "").trim().toUpperCase();
}

function isValidInviteCode(value) {
  return /^KL-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(value);
}

function isPlaceholderEmail(email) {
  return email.includes("replace-with-real-email") || email.endsWith("@example.invalid");
}

function isReservedEmailDomain(email) {
  const domain = email.split("@").pop() ?? "";
  return domain === "localhost"
    || domain === "example.com"
    || domain === "example.net"
    || domain === "example.org"
    || domain.endsWith(".localhost")
    || domain.endsWith(".invalid")
    || domain.endsWith(".test")
    || domain.endsWith(".example");
}

const absoluteCsvPath = path.resolve(process.cwd(), csvPath);
if (!fs.existsSync(absoluteCsvPath)) {
  console.error(`CSV file not found: ${absoluteCsvPath}`);
  process.exit(1);
}

const rows = fs.readFileSync(absoluteCsvPath, "utf8")
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean)
  .map(parseCsvLine);

const header = rows[0]?.map((value) => value.toLowerCase()) ?? [];
const hasHeader = header.includes("email");
const dataRows = hasHeader ? rows.slice(1) : rows;
const emailIndex = hasHeader ? header.indexOf("email") : 0;
const inviteCodeIndex = hasHeader ? header.indexOf("invite_code") : -1;
const noteIndex = hasHeader ? header.indexOf("note") : 1;
const requiredActionsIndex = hasHeader ? header.indexOf("required_actions") : -1;
const pairedWithIndex = hasHeader ? header.indexOf("paired_with") : -1;

const invites = dataRows
  .map((row) => ({
    email: String(row[emailIndex] ?? "").trim().toLowerCase(),
    inviteCode: inviteCodeIndex >= 0 ? normalizeInviteCode(row[inviteCodeIndex]) : "",
    note: noteIndex >= 0 ? String(row[noteIndex] ?? "").trim() : "",
    requiredActions: requiredActionsIndex >= 0 ? String(row[requiredActionsIndex] ?? "").trim() : "",
    pairedWith: pairedWithIndex >= 0 ? String(row[pairedWithIndex] ?? "").trim() : "",
  }))
  .filter((row) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email) && !isPlaceholderEmail(row.email));

const uniqueInvites = Array.from(new Map(invites.map((invite) => [invite.email, invite])).values());

if (!uniqueInvites.length) {
  console.error("No valid emails found in CSV.");
  process.exit(1);
}

if (requireTen && uniqueInvites.length !== 10) {
  console.error(`Expected exactly 10 valid real tester emails, found ${uniqueInvites.length}.`);
  process.exit(1);
}

if (shouldApply && !requireTen) {
  console.error("Refusing to apply beta invites without --require-10.");
  process.exit(1);
}

if (shouldApply) {
  const reservedEmails = uniqueInvites.filter((invite) => isReservedEmailDomain(invite.email));
  if (reservedEmails.length) {
    console.error("Refusing to apply beta invites with reserved/test email domains:");
    for (const invite of reservedEmails) console.error(`- ${invite.email}`);
    process.exit(1);
  }
}

const malformedInviteCodes = uniqueInvites.filter((invite) => invite.inviteCode && !isValidInviteCode(invite.inviteCode));
if (malformedInviteCodes.length) {
  console.error("Invalid invite_code value(s). Expected format like KL-1234-ABCD:");
  for (const invite of malformedInviteCodes) console.error(`- ${invite.email}: ${invite.inviteCode}`);
  process.exit(1);
}

const providedCodes = uniqueInvites.map((invite) => invite.inviteCode).filter(Boolean);
const duplicateCodes = providedCodes.filter((code, index) => providedCodes.indexOf(code) !== index);
if (duplicateCodes.length) {
  console.error("Duplicate invite_code value(s) in CSV:");
  for (const code of Array.from(new Set(duplicateCodes))) console.error(`- ${code}`);
  process.exit(1);
}

const generatedInvites = uniqueInvites.map((invite) => ({
  ...invite,
  inviteCode: invite.inviteCode || inviteCodeFor(invite.email),
}));

const valueRows = generatedInvites.map((invite) => {
  const metadata = {
    required_actions: invite.requiredActions,
    paired_with: invite.pairedWith,
  };
  return `  (${sqlString(invite.email)}, ${sqlString(invite.inviteCode)}, 'pending', ${sqlString(invite.note)}, ${sqlJsonb(metadata)})`;
});

const sql = `-- Generated beta invites for real launch testers.
-- This file creates invite records only and must not be used for fake public app activity.

insert into public.beta_invites (email, invite_code, status, note, metadata)
values
${valueRows.join(",\n")}
on conflict ((lower(email))) do update
set
  status = case when public.beta_invites.status = 'accepted' then public.beta_invites.status else excluded.status end,
  invite_code = case when public.beta_invites.status = 'accepted' then public.beta_invites.invite_code else excluded.invite_code end,
  note = excluded.note,
  metadata = excluded.metadata,
  updated_at = now();
`;

const outputPath = path.join(os.tmpdir(), `kurdlove-beta-invites-${Date.now()}.sql`);
const sendListPath = sendListArg
  ? path.resolve(process.cwd(), sendListArg)
  : path.join(os.tmpdir(), `kurdlove-beta-invite-send-list-${Date.now()}.csv`);
fs.writeFileSync(outputPath, sql, "utf8");

const sendListCsv = [
  ["email", "invite_code", "note", "required_actions", "paired_with", "message"].join(","),
  ...generatedInvites.map((invite) => [
    invite.email,
    invite.inviteCode,
    invite.note,
    invite.requiredActions,
    invite.pairedWith,
    [
      `Your KurdLove beta invite code is ${invite.inviteCode}.`,
      `Use ${invite.email} when creating your account.`,
      `Assigned test role: ${invite.note || "Launch QA"}.`,
      invite.requiredActions ? `Required actions: ${invite.requiredActions}.` : "",
      invite.pairedWith ? `Paired with: ${invite.pairedWith}.` : "",
    ].filter(Boolean).join(" "),
  ].map(csvString).join(",")),
].join("\n");
fs.writeFileSync(sendListPath, `${sendListCsv}\n`, "utf8");

console.log(`Prepared ${generatedInvites.length} invite record(s).`);
console.log(`SQL preview: ${outputPath}`);
console.log(`Tester send-list: ${sendListPath}`);
console.log("If an email already has an accepted invite, Supabase keeps its existing invite code.");

if (!shouldApply) {
  console.log("Dry run only. Add --apply to write invites to the linked Supabase database.");
  process.exit(0);
}

const result = spawnSync("supabase", ["db", "query", "--linked", "--file", outputPath], {
  cwd: process.cwd(),
  encoding: "utf8",
  shell: true,
  stdio: "inherit",
});

process.exit(result.status ?? 1);
