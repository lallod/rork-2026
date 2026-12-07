#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const manifestPath = path.join(root, "docs", "synthetic-photo-realistic-pilot-manifest.csv");
const defaultImageDir = path.join(root, "sites", "synthetic-photo-pool-host", "public", "synthetic-pool-realistic-pilot");
const failures = [];
const warnings = [];

function parseArgs(argv) {
  const args = { imageDir: defaultImageDir, requireImages: false };
  for (let index = 2; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--require-images") args.requireImages = true;
    if (value === "--image-dir") {
      args.imageDir = path.resolve(argv[index + 1] ?? "");
      index += 1;
    }
  }
  return args;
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

function readManifest() {
  if (!fs.existsSync(manifestPath)) {
    failures.push(`Missing manifest: ${manifestPath}`);
    return [];
  }

  const lines = fs.readFileSync(manifestPath, "utf8").split(/\r?\n/).filter(Boolean);
  const header = parseCsvLine(lines[0] ?? "");
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return Object.fromEntries(header.map((key, index) => [key, values[index] ?? ""]));
  });
}

function groupCount(rows, key) {
  const counts = new Map();
  for (const row of rows) counts.set(row[key], (counts.get(row[key]) ?? 0) + 1);
  return counts;
}

function expectCount(counts, key, expected, label) {
  const actual = counts.get(key) ?? 0;
  if (actual !== expected) failures.push(`${label} ${key} is ${actual}; expected ${expected}.`);
}

function validateRows(rows, args) {
  if (rows.length !== 160) failures.push(`Manifest has ${rows.length} image rows; expected 160.`);

  const people = groupCount(rows, "person_id");
  if (people.size !== 40) failures.push(`Manifest has ${people.size} people; expected 40.`);
  for (const [personId, count] of people) {
    if (count !== 4) failures.push(`${personId} has ${count} image rows; expected 4.`);
  }

  const genders = groupCount(rows, "gender");
  expectCount(genders, "woman", 80, "Gender row count");
  expectCount(genders, "man", 80, "Gender row count");

  const ageGroups = groupCount(rows, "age_group");
  expectCount(ageGroups, "18-22", 24, "Age group row count");
  expectCount(ageGroups, "23-29", 80, "Age group row count");
  expectCount(ageGroups, "30-36", 40, "Age group row count");
  expectCount(ageGroups, "37-45", 16, "Age group row count");
  if ((ageGroups.get("46-55") ?? 0) > 0 || (ageGroups.get("56+") ?? 0) > 0) {
    failures.push("Pilot must not include 46+ age groups.");
  }

  const situations = groupCount(rows, "situation");
  for (const situation of ["primary_portrait", "diaspora_lifestyle", "kurdish_culture", "full_body_activity"]) {
    expectCount(situations, situation, 40, "Situation row count");
  }

  const filenames = new Set();
  for (const row of rows) {
    if (!row.filename.endsWith(".webp")) failures.push(`${row.filename} must be .webp.`);
    if (filenames.has(row.filename)) failures.push(`Duplicate filename: ${row.filename}`);
    filenames.add(row.filename);
    if (!row.prompt.includes("fictional non-real person")) failures.push(`${row.filename} prompt must declare fictional non-real person.`);
    if (!row.prompt.includes("no minors")) failures.push(`${row.filename} prompt must block minors.`);
    if (!row.prompt.includes("no celebrity resemblance")) failures.push(`${row.filename} prompt must block celebrity resemblance.`);
  }

  const previewPath = path.join(root, "docs", "assets", "synthetic-photo-pilot", "realistic-pilot-preview-contact-sheet.png");
  if (!fs.existsSync(previewPath)) failures.push(`Missing pilot preview contact sheet: ${previewPath}`);

  const missingImages = [];
  const smallImages = [];
  if (!fs.existsSync(args.imageDir)) {
    const message = `Pilot image directory does not exist yet: ${args.imageDir}`;
    if (args.requireImages) failures.push(message);
    else warnings.push(message);
  } else {
    for (const row of rows) {
      const imagePath = path.join(args.imageDir, row.filename);
      if (!fs.existsSync(imagePath)) {
        missingImages.push(row.filename);
        continue;
      }
      const size = fs.statSync(imagePath).size;
      if (size < 5_000) smallImages.push(`${row.filename} (${size} bytes)`);
    }
  }

  if (missingImages.length) {
    const target = args.requireImages ? failures : warnings;
    target.push(`Missing ${missingImages.length} pilot image files in ${args.imageDir}.`);
    for (const filename of missingImages.slice(0, 10)) target.push(`missing: ${filename}`);
    if (missingImages.length > 10) target.push(`...and ${missingImages.length - 10} more.`);
  }
  if (smallImages.length) failures.push(`Pilot images look too small: ${smallImages.slice(0, 10).join(", ")}`);
}

const args = parseArgs(process.argv);
const rows = readManifest();
validateRows(rows, args);

if (failures.length) {
  console.error("Realistic synthetic photo pilot check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Realistic synthetic photo pilot plan check passed.");
console.log(`- manifest rows: ${rows.length}`);
console.log(`- people: ${new Set(rows.map((row) => row.person_id)).size}`);
console.log(`- image dir: ${args.imageDir}`);
for (const warning of warnings) console.log(`Warning: ${warning}`);
