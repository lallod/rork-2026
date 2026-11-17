#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { cell, isReservedOrPlaceholderEmail, readCsv } = require("./beta-csv-utils.cjs");

const args = process.argv.slice(2);

function readArg(name) {
  const index = args.indexOf(name);
  return index === -1 ? "" : args[index + 1] || "";
}

function printHelp() {
  console.log(`Usage:
  pnpm beta:invite-messages -- --file beta-send-list.csv
  pnpm beta:invite-messages -- --file beta-send-list.csv --out docs/beta-invite-messages.md
  pnpm beta:invite-messages -- --file beta-send-list.csv --out docs/beta-invite-messages-no.md --locale no

Creates copy-paste invite messages from a beta send-list CSV.
It does not send email, create users, create invites, or write database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const sendListPath = path.resolve(process.cwd(), readArg("--file") || "beta-send-list.csv");
const outPath = path.resolve(process.cwd(), readArg("--out") || "docs/beta-invite-messages.md");
const locale = (readArg("--locale") || "en").toLowerCase();

if (!["en", "no"].includes(locale)) {
  console.error("Unsupported locale. Use --locale en or --locale no.");
  process.exit(1);
}

let sendList;
try {
  sendList = readCsv(sendListPath, "Send-list");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const { header, rows } = sendList;
const requiredColumns = ["email", "invite_code", "note", "required_actions", "paired_with"];
const missingColumns = requiredColumns.filter((column) => !header.includes(column));
if (missingColumns.length) {
  console.error(`Send-list is missing required column(s): ${missingColumns.join(", ")}`);
  process.exit(1);
}

const records = rows.map((row) => ({
  email: cell(row, header, "email"),
  inviteCode: cell(row, header, "invite_code"),
  note: cell(row, header, "note"),
  requiredActions: cell(row, header, "required_actions"),
  pairedWith: cell(row, header, "paired_with"),
}));

const failures = [];
if (records.length !== 10) failures.push(`Expected exactly 10 invite messages, found ${records.length}.`);
for (const [index, record] of records.entries()) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)) failures.push(`Row ${index + 2}: invalid email.`);
  if (!record.inviteCode) failures.push(`Row ${index + 2}: missing invite_code.`);
  if (!record.note) failures.push(`Row ${index + 2}: missing note.`);
  if (!record.requiredActions) failures.push(`Row ${index + 2}: missing required_actions.`);
  if (isReservedOrPlaceholderEmail(record.email)) failures.push(`Row ${index + 2}: replace reserved/test email before sending messages.`);
}

if (failures.length) {
  console.error("Could not create beta invite messages:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

const lines = locale === "no"
  ? [
      "# KurdLove Beta Invitasjonsmeldinger",
      "",
      "Kopier én seksjon per tester til e-post eller meldingsverktøyet du bruker. Denne filen sender ingenting.",
      "",
    ]
  : [
      "# KurdLove Beta Invite Messages",
      "",
      "Copy one section per tester into your chosen email or messaging tool. This file does not send anything.",
      "",
    ];

function pushEnglishMessage(record) {
  lines.push(
    `## ${record.note} / ${record.email}`,
    "",
    "Subject: KurdLove beta test invite",
    "",
    "Hi!",
    "",
    "You are invited to help test KurdLove before launch. This is a real beta test, so please use your real account details and only upload photos/content you are comfortable using for testing.",
    "",
    `Your beta invite code: \`${record.inviteCode}\``,
    "",
    `Use this email when creating your account: \`${record.email}\``,
    "",
    `Your assigned test role: ${record.note}`,
    "",
    `Required actions: ${record.requiredActions}`,
    "",
    record.pairedWith ? `Paired tester: ${record.pairedWith}` : "",
    "",
    "What to do:",
    "",
    "1. Create your account with the email above.",
    "2. Enter your beta invite code if the app asks for it.",
    "3. Complete onboarding fully.",
    "4. Upload at least one real profile photo from your device.",
    "5. Wait for admin approval if your photo or content needs review.",
    "6. Complete your assigned test role.",
    "",
    "Important:",
    "",
    "- Do not pretend to be another person.",
    "- Do not use someone else's photos.",
    "- Do not send private or sensitive information in test messages.",
    "- Tell us if you want your beta content removed before public launch.",
    "",
    "Report problems with what you tried, what happened, screenshot if possible, device/browser/app version, and your tester role.",
    "",
  );
}

function pushNorwegianMessage(record) {
  lines.push(
    `## ${record.note} / ${record.email}`,
    "",
    "Emne: KurdLove beta-test invitasjon",
    "",
    "Hei!",
    "",
    "Du er invitert til å hjelpe oss med å teste KurdLove før lansering. Dette er en ekte beta-test, så bruk din egen konto og last bare opp bilder og innhold du er komfortabel med å bruke i testperioden.",
    "",
    `Din beta-invitasjonskode: \`${record.inviteCode}\``,
    "",
    `Bruk denne e-posten når du oppretter konto: \`${record.email}\``,
    "",
    `Din testrolle: ${record.note}`,
    "",
    `Oppgaver du skal gjøre: ${record.requiredActions}`,
    "",
    record.pairedWith ? `Koblet testkonto: ${record.pairedWith}` : "",
    "",
    "Dette skal du gjøre:",
    "",
    "1. Opprett konto med e-posten over.",
    "2. Skriv inn beta-koden hvis appen ber om det.",
    "3. Fullfør onboarding.",
    "4. Last opp minst ett ekte profilbilde fra enheten din.",
    "5. Vent på admin-godkjenning hvis bildet eller innholdet må vurderes.",
    "6. Fullfør testrollen din.",
    "",
    "Viktig:",
    "",
    "- Ikke lat som du er en annen person.",
    "- Ikke bruk bilder av andre personer uten tillatelse.",
    "- Ikke send privat eller sensitiv informasjon i testmeldinger.",
    "- Si fra hvis du vil at beta-innholdet ditt skal fjernes før offentlig lansering.",
    "",
    "Rapporter feil med hva du prøvde, hva som skjedde, skjermbilde hvis mulig, enhet/nettleser/appversjon og testrollen din.",
    "",
  );
}

for (const record of records) {
  if (locale === "no") {
    pushNorwegianMessage(record);
  } else {
    pushEnglishMessage(record);
  }
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${lines.filter((line, index, array) => line || array[index - 1]).join("\n").trim()}\n`, "utf8");
console.log(`Wrote beta invite messages: ${outPath}`);
