#!/usr/bin/env node

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");

const root = process.cwd();
const batchRoot = path.join(root, "artifacts", "bashur-50");
const catalogPath = path.join(batchRoot, "PROFILE_CATALOG.csv");
const profilesRoot = path.join(batchRoot, "profiles");
const publicRoot = path.join(root, "sites", "synthetic-photo-pool-host", "public");
const poolRoot = path.join(publicRoot, "synthetic-pool-bashur50");
const publicManifestPath = path.join(poolRoot, "manifest.csv");
const hostedManifestPath = path.join(root, "docs", "bashur-50-hosted-manifest.csv");
const qaReportPath = path.join(batchRoot, "HOST_PACKAGE_QA.json");

const expectedSlots = [
  { sourceSuffix: "01_PRIMARY.png", outputName: "0-primary.webp", category: "portrait" },
  { sourceSuffix: "02_CITY.png", outputName: "1-city.webp", category: "travel" },
  { sourceSuffix: "03_LIFESTYLE.png", outputName: "2-lifestyle.webp", category: "lifestyle" },
  { sourceSuffix: "04_CULTURE.png", outputName: "3-culture.webp", category: "culture" },
];

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    const next = line[index + 1];
    if (quoted && character === '"' && next === '"') {
      current += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      values.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  if (quoted) throw new Error("Catalog contains an unterminated quoted value.");
  values.push(current);
  return values;
}

function readCsv(filePath) {
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/u).filter(Boolean);
  const columns = parseCsvLine(lines[0] || "");
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return Object.fromEntries(columns.map((column, index) => [column, values[index] || ""]));
  });
}

function csvCell(value) {
  const text = String(value ?? "");
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function slug(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/gu, "_")
    .replace(/^_+|_+$/gu, "")
    .toLowerCase();
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function assertSafeOutputDirectory() {
  const resolvedPublicRoot = path.resolve(publicRoot);
  const resolvedPoolRoot = path.resolve(poolRoot);
  if (
    path.basename(resolvedPoolRoot) !== "synthetic-pool-bashur50"
    || !resolvedPoolRoot.startsWith(`${resolvedPublicRoot}${path.sep}`)
  ) {
    throw new Error(`Unsafe output directory: ${resolvedPoolRoot}`);
  }
}

function findProfileDirectory(profileId) {
  const matches = fs.readdirSync(profilesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(`${profileId}_`));
  if (matches.length !== 1) {
    throw new Error(`Expected one source directory for ${profileId}; found ${matches.length}.`);
  }
  return path.join(profilesRoot, matches[0].name);
}

function validateCatalog(rows) {
  if (rows.length !== 50) throw new Error(`Expected 50 catalog rows; found ${rows.length}.`);
  const ids = new Set();
  const genders = { female: 0, male: 0 };
  for (const row of rows) {
    if (!/^B50-\d{3}$/u.test(row.profile_id)) throw new Error(`Invalid profile ID: ${row.profile_id}`);
    if (ids.has(row.profile_id)) throw new Error(`Duplicate profile ID: ${row.profile_id}`);
    if (!(row.gender in genders)) throw new Error(`Invalid gender for ${row.profile_id}: ${row.gender}`);
    ids.add(row.profile_id);
    genders[row.gender] += 1;
  }
  if (genders.female !== 25 || genders.male !== 25) {
    throw new Error(`Expected a 25/25 gender split; found ${genders.female}/${genders.male}.`);
  }
  return genders;
}

async function main() {
  if (!fs.existsSync(catalogPath)) throw new Error(`Missing catalog: ${catalogPath}`);
  if (!fs.existsSync(profilesRoot)) throw new Error(`Missing profile sources: ${profilesRoot}`);

  const rows = readCsv(catalogPath);
  const genders = validateCatalog(rows);
  assertSafeOutputDirectory();
  fs.rmSync(poolRoot, { recursive: true, force: true });
  fs.mkdirSync(poolRoot, { recursive: true });

  const manifestRows = [];
  const sourceHashes = new Set();
  const outputHashes = new Set();
  let sourceBytes = 0;
  let outputBytes = 0;

  for (const row of rows.sort((a, b) => a.profile_id.localeCompare(b.profile_id))) {
    const profileDirectory = findProfileDirectory(row.profile_id);
    const appDirectory = path.join(profileDirectory, "app");
    const publicImages = fs.readdirSync(appDirectory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".png"));
    if (publicImages.length !== 4) {
      throw new Error(`${row.profile_id} must contain exactly four public PNG files.`);
    }

    const privateIdentityDirectory = path.join(profileDirectory, "identity");
    if (!fs.existsSync(privateIdentityDirectory)) {
      throw new Error(`${row.profile_id} is missing its private identity anchor.`);
    }

    const normalizedId = row.profile_id.toLowerCase();
    const outputDirectory = path.join(poolRoot, normalizedId);
    fs.mkdirSync(outputDirectory, { recursive: true });

    for (let slot = 0; slot < expectedSlots.length; slot += 1) {
      const expected = expectedSlots[slot];
      const sourcePrefix = row.profile_id.replace("-", "_");
      const sourceName = `${sourcePrefix}_${expected.sourceSuffix}`;
      const sourcePath = path.join(appDirectory, sourceName);
      if (!fs.existsSync(sourcePath)) throw new Error(`Missing source image: ${sourcePath}`);

      const sourceStat = fs.statSync(sourcePath);
      sourceBytes += sourceStat.size;
      const sourceHash = sha256(sourcePath);
      if (sourceHashes.has(sourceHash)) throw new Error(`Duplicate public source image: ${sourceName}`);
      sourceHashes.add(sourceHash);

      const outputPath = path.join(outputDirectory, expected.outputName);
      await sharp(sourcePath, { failOn: "error" })
        .rotate()
        .resize({
          width: 768,
          height: 1152,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 78, effort: 6, smartSubsample: true })
        .toFile(outputPath);

      const metadata = await sharp(outputPath, { failOn: "error" }).metadata();
      if (
        metadata.format !== "webp"
        || !metadata.width
        || !metadata.height
        || metadata.width > 768
        || metadata.height > 1152
        || metadata.width < 500
        || metadata.height < 840
      ) {
        throw new Error(`Invalid optimized dimensions for ${row.profile_id} slot ${slot}.`);
      }

      const outputStat = fs.statSync(outputPath);
      const outputHash = sha256(outputPath);
      if (outputHashes.has(outputHash)) throw new Error(`Duplicate optimized image: ${outputPath}`);
      outputHashes.add(outputHash);
      outputBytes += outputStat.size;

      manifestRows.push({
        filename: `${normalizedId}/${expected.outputName}`,
        identity_key: row.profile_id,
        image_slot: slot,
        category: expected.category,
        presentation_gender: row.gender,
        country_scope: "global",
        tags: [
          "disclosed_ai",
          "bashur_50",
          "shared_identity",
          "kurdish",
          slug(row.city),
          ...String(row.dialects || "").split(/[;|/]/u).map(slug),
        ].filter(Boolean).join("|"),
        max_profile_assignments: 1,
        sha256: outputHash,
        bytes: outputStat.size,
        width: metadata.width,
        height: metadata.height,
      });
    }
  }

  if (manifestRows.length !== 200 || sourceHashes.size !== 200 || outputHashes.size !== 200) {
    throw new Error("The host package did not produce exactly 200 unique public images.");
  }

  const manifestColumns = [
    "filename",
    "identity_key",
    "image_slot",
    "category",
    "presentation_gender",
    "country_scope",
    "tags",
    "max_profile_assignments",
    "sha256",
    "bytes",
    "width",
    "height",
  ];
  const manifest = `${manifestColumns.join(",")}\n${manifestRows
    .map((row) => manifestColumns.map((column) => csvCell(row[column])).join(","))
    .join("\n")}\n`;
  fs.writeFileSync(publicManifestPath, manifest, "utf8");
  fs.writeFileSync(hostedManifestPath, manifest, "utf8");

  const report = {
    ok: true,
    generatedAt: new Date().toISOString(),
    catalogProfiles: rows.length,
    femaleProfiles: genders.female,
    maleProfiles: genders.male,
    publicImages: manifestRows.length,
    identityAnchorsPublished: 0,
    rejectedImagesPublished: 0,
    uniqueSourceHashes: sourceHashes.size,
    uniqueOutputHashes: outputHashes.size,
    sourceBytes,
    outputBytes,
    sourceMiB: Number((sourceBytes / 1024 / 1024).toFixed(2)),
    outputMiB: Number((outputBytes / 1024 / 1024).toFixed(2)),
    reductionPercent: Number(((1 - outputBytes / sourceBytes) * 100).toFixed(2)),
    manifestRows: manifestRows.length,
    maxProfileAssignments: 1,
    disclosureTagPresent: manifestRows.every((row) => row.tags.split("|").includes("disclosed_ai")),
    publicPoolDirectory: path.relative(root, poolRoot),
    publicManifest: path.relative(root, publicManifestPath),
    hostedManifest: path.relative(root, hostedManifestPath),
  };
  fs.writeFileSync(qaReportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
