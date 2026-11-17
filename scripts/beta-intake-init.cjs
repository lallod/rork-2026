#!/usr/bin/env node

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
  pnpm beta:intake-init
  pnpm beta:intake-init -- --out docs/beta-tester-intake.csv
  pnpm beta:intake-init -- --force

Creates the private beta tester intake CSV from the safe template.
It does not create users, invites, content, activity, or database rows.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const templatePath = path.resolve(root, readArg("--template") || "docs/beta-tester-intake-template.csv");
const outPath = path.resolve(root, readArg("--out") || "docs/beta-tester-intake.csv");
const force = args.includes("--force");

if (!fs.existsSync(templatePath)) {
  console.error(`Intake template not found: ${templatePath}`);
  process.exit(1);
}

if (fs.existsSync(outPath) && !force) {
  console.error(`Refusing to overwrite existing intake file: ${outPath}`);
  console.error("Use --force only if you intentionally want to reset the private intake file.");
  process.exit(1);
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.copyFileSync(templatePath, outPath);

console.log(`Created private beta tester intake file: ${outPath}`);
console.log("Next:");
console.log(`1. Fill ${path.relative(root, outPath).replaceAll(path.sep, "/")} with 10 real tester emails and consent_confirmed=yes.`);
console.log("2. Apply intake:");
console.log(`   pnpm beta:tracker-apply-intake -- --intake ${path.relative(root, outPath).replaceAll(path.sep, "/")} --out docs/beta-launch-tracker.csv`);
