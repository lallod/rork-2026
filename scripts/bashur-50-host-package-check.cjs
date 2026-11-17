#!/usr/bin/env node

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");

const root = process.cwd();
const siteRoot = path.join(root, "sites", "synthetic-photo-pool-host");
const publicPoolRoot = path.join(siteRoot, "public", "synthetic-pool-bashur50");
const distPoolRoot = path.join(siteRoot, "dist", "client", "__assets", "synthetic-pool-bashur50");
const manifestPath = path.join(publicPoolRoot, "manifest.csv");
const distManifestPath = path.join(distPoolRoot, "manifest.csv");
const workerPath = path.join(siteRoot, "dist", "server", "index.js");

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

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

async function main() {
  for (const requiredPath of [manifestPath, distManifestPath, workerPath]) {
    if (!fs.existsSync(requiredPath)) throw new Error(`Missing built host file: ${requiredPath}`);
  }
  if (!fs.readFileSync(manifestPath).equals(fs.readFileSync(distManifestPath))) {
    throw new Error("The public and built manifests differ.");
  }

  const rows = readCsv(manifestPath);
  if (rows.length !== 200) throw new Error(`Expected 200 manifest rows; found ${rows.length}.`);
  const identities = new Map();
  const hashes = new Set();
  const genders = { female: new Set(), male: new Set() };
  let totalBytes = 0;

  for (const row of rows) {
    if (!/^b50-\d{3}\/[0-3]-(?:primary|city|lifestyle|culture)[.]webp$/u.test(row.filename)) {
      throw new Error(`Unexpected public filename: ${row.filename}`);
    }
    if (/identity|rejected|anchor/iu.test(row.filename)) {
      throw new Error(`Private or rejected asset entered the host package: ${row.filename}`);
    }
    if (!/^B50-\d{3}$/u.test(row.identity_key)) throw new Error(`Invalid identity: ${row.identity_key}`);
    if (!(row.presentation_gender in genders)) throw new Error(`Invalid gender: ${row.presentation_gender}`);
    if (row.country_scope !== "global") throw new Error(`Invalid country scope for ${row.filename}.`);
    if (Number(row.max_profile_assignments) !== 1) {
      throw new Error(`Invalid assignment limit for ${row.filename}.`);
    }
    if (!String(row.tags).split("|").includes("disclosed_ai")) {
      throw new Error(`Missing disclosure tag for ${row.filename}.`);
    }

    const slot = Number(row.image_slot);
    if (!Number.isInteger(slot) || slot < 0 || slot > 3) throw new Error(`Invalid slot for ${row.filename}.`);
    const slots = identities.get(row.identity_key) || new Set();
    if (slots.has(slot)) throw new Error(`Duplicate slot ${slot} for ${row.identity_key}.`);
    slots.add(slot);
    identities.set(row.identity_key, slots);
    genders[row.presentation_gender].add(row.identity_key);

    const publicPath = path.join(publicPoolRoot, ...row.filename.split("/"));
    const distPath = path.join(distPoolRoot, ...row.filename.split("/"));
    for (const imagePath of [publicPath, distPath]) {
      if (!fs.existsSync(imagePath)) throw new Error(`Missing hosted image: ${imagePath}`);
    }
    if (!fs.readFileSync(publicPath).equals(fs.readFileSync(distPath))) {
      throw new Error(`Built image differs from public source: ${row.filename}`);
    }

    const hash = sha256(publicPath);
    const stat = fs.statSync(publicPath);
    const metadata = await sharp(publicPath, { failOn: "error" }).metadata();
    if (hash !== row.sha256) throw new Error(`Hash mismatch for ${row.filename}.`);
    if (hashes.has(hash)) throw new Error(`Duplicate hosted image hash: ${row.filename}`);
    if (stat.size !== Number(row.bytes)) throw new Error(`Byte count mismatch for ${row.filename}.`);
    if (metadata.format !== "webp") throw new Error(`Unexpected image format for ${row.filename}.`);
    if (metadata.width !== Number(row.width) || metadata.height !== Number(row.height)) {
      throw new Error(`Dimension mismatch for ${row.filename}.`);
    }
    hashes.add(hash);
    totalBytes += stat.size;
  }

  if (identities.size !== 50) throw new Error(`Expected 50 identities; found ${identities.size}.`);
  for (const [identity, slots] of identities) {
    if (slots.size !== 4) throw new Error(`${identity} does not have four hosted slots.`);
  }
  if (genders.female.size !== 25 || genders.male.size !== 25) {
    throw new Error(`Expected 25/25 gender split; found ${genders.female.size}/${genders.male.size}.`);
  }

  const publicImages = fs.readdirSync(publicPoolRoot, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".webp"));
  const distImages = fs.readdirSync(distPoolRoot, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".webp"));
  if (publicImages.length !== 200 || distImages.length !== 200) {
    throw new Error(`Expected 200 public/built images; found ${publicImages.length}/${distImages.length}.`);
  }

  const workerSource = fs.readFileSync(workerPath, "utf8");
  const workerBytes = fs.statSync(workerPath).size;
  if (
    !workerSource.includes("env.ASSETS.fetch")
    || !workerSource.includes("/__assets")
    || !workerSource.includes('headers.set("Content-Type", "image/webp")')
    || !workerSource.includes("max-age=31536000, immutable")
  ) {
    throw new Error("Worker does not provide controlled static image delivery.");
  }
  if (workerBytes > 100_000) throw new Error(`Worker is unexpectedly large: ${workerBytes} bytes.`);

  console.log(JSON.stringify({
    ok: true,
    profiles: identities.size,
    femaleProfiles: genders.female.size,
    maleProfiles: genders.male.size,
    images: rows.length,
    uniqueHashes: hashes.size,
    totalBytes,
    totalMiB: Number((totalBytes / 1024 / 1024).toFixed(2)),
    privateAssetsPublished: 0,
    rejectedAssetsPublished: 0,
    workerBytes,
    staticAssetDelivery: true,
    controlledPublicRoutes: true,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
