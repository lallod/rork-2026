#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
const root = process.cwd();
const sourcePath = path.join(root, "docs", "synthetic-photo-realistic-pilot-manifest.csv");
const defaultImageDir = path.join(root, "sites", "synthetic-photo-pool-host", "public", "synthetic-pool-realistic-pilot");

function argValue(name, fallback = "") {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1] || fallback;
}

function hasFlag(name) {
  return args.includes(name);
}

function printHelp() {
  console.log(`Usage:
  node scripts/synthetic-photo-realistic-pilot-hosted-manifest.cjs
  node scripts/synthetic-photo-realistic-pilot-hosted-manifest.cjs --out docs/synthetic-photo-pool-realistic-pilot-hosted-manifest.csv --max-profile-assignments 200

Converts the detailed realistic pilot manifest into the hosted-pool CSV used by synthetic:photo-pool:import/finalize.
`);
}

if (hasFlag("--help") || hasFlag("-h")) {
  printHelp();
  process.exit(0);
}

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (quoted && char === '"' && next === '"') {
      current += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && char === ",") {
      values.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  values.push(current);
  return values;
}

function readDetailedManifest() {
  if (!fs.existsSync(sourcePath)) throw new Error(`Missing source manifest: ${sourcePath}`);
  const lines = fs.readFileSync(sourcePath, "utf8").split(/\r?\n/).filter(Boolean);
  const header = parseCsvLine(lines[0] ?? "");
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return Object.fromEntries(header.map((key, index) => [key, values[index] ?? ""]));
  });
}

function categoryFromSituation(situation) {
  if (situation === "primary_portrait") return "portrait";
  if (situation === "diaspora_lifestyle") return "lifestyle";
  if (situation === "kurdish_culture") return "culture";
  if (situation === "full_body_activity") return "full_body";
  return "portrait";
}

function slug(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function csv(value) {
  const raw = String(value ?? "");
  if (!/[",\r\n]/.test(raw)) return raw;
  return `"${raw.replace(/"/g, '""')}"`;
}

const outPath = path.resolve(process.cwd(), argValue("--out", "docs/synthetic-photo-pool-realistic-pilot-hosted-manifest.csv"));
const publicOutPath = path.resolve(
  process.cwd(),
  argValue("--public-out", "sites/synthetic-photo-pool-host/public/synthetic-photo-pool-realistic-pilot-hosted-manifest.csv")
);
const imageDir = path.resolve(process.cwd(), argValue("--image-dir", defaultImageDir));
const maxProfileAssignments = Math.max(1, Math.min(1000, Number(argValue("--max-profile-assignments", "200")) || 200));
const rows = readDetailedManifest();
const seen = new Set();
const failures = [];

const hostedRows = rows.map((row) => {
  const filename = String(row.filename || "").trim();
  if (!filename.endsWith(".webp")) failures.push(`${filename || "(blank)"} must be .webp`);
  if (seen.has(filename)) failures.push(`Duplicate filename: ${filename}`);
  seen.add(filename);

  const imagePath = path.join(imageDir, filename);
  if (!fs.existsSync(imagePath)) failures.push(`Missing image file: ${imagePath}`);

  const category = categoryFromSituation(row.situation);
  const country = slug(row.country_scope);
  const tags = [
    "realistic_pilot",
    "synthetic",
    "kurdish_diaspora",
    `age_${slug(row.age_group)}`,
    country,
    slug(row.situation),
    slug(row.person_id),
  ].filter(Boolean);

  return [
    filename,
    row.person_id,
    String(Math.max(0, Number(row.image_slot || 1) - 1)),
    category,
    row.gender,
    "global",
    tags.join("|"),
    String(maxProfileAssignments),
  ];
});

if (hostedRows.length !== 160) failures.push(`Expected 160 rows, found ${hostedRows.length}.`);

if (failures.length) {
  console.error("Realistic hosted manifest build failed:");
  for (const failure of failures.slice(0, 30)) console.error(`- ${failure}`);
  if (failures.length > 30) console.error(`- ...and ${failures.length - 30} more.`);
  process.exit(1);
}

const content = [
  "filename,identity_key,image_slot,category,presentation_gender,country_scope,tags,max_profile_assignments",
  ...hostedRows.map((row) => row.map(csv).join(",")),
].join("\n") + "\n";

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, content, "utf8");
fs.mkdirSync(path.dirname(publicOutPath), { recursive: true });
fs.writeFileSync(publicOutPath, content, "utf8");

console.log(`Realistic synthetic photo hosted manifest written: ${outPath}`);
console.log(`Realistic synthetic photo hosted manifest copied to host: ${publicOutPath}`);
console.log(`- image rows: ${hostedRows.length}`);
console.log(`- max profile assignments per image: ${maxProfileAssignments}`);
console.log(`- total assignment capacity: ${hostedRows.length * maxProfileAssignments}`);
