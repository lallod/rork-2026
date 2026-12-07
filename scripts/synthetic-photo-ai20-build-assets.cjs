#!/usr/bin/env node

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const sharp = (() => {
  try {
    return require("sharp");
  } catch {
    return require(path.join(root, "apps", "web", "node_modules", "sharp"));
  }
})();

const sourceManifestPath = path.join(root, "docs", "disclosed-ai-profile-200-image-prompts.csv");
const poolDir = path.join(root, "sites", "synthetic-photo-pool-host", "public", "synthetic-pool-ai20");
const sheetsDir = path.join(root, ".tmp", "disclosed-ai-profile-200-sheets");
const hostedManifestPath = path.join(root, "docs", "disclosed-ai-profile-200-hosted-manifest.csv");
const publicManifestPath = path.join(poolDir, "manifest.csv");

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

function readCsv(filePath) {
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/u).filter(Boolean);
  const header = parseCsvLine(lines[0] || "");
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return Object.fromEntries(header.map((column, index) => [column, values[index] || ""]));
  });
}

function csvCell(value) {
  const text = String(value ?? "");
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function categoryFor(situation) {
  if (situation === "daily_lifestyle") return "lifestyle";
  if (situation === "culture_style") return "culture";
  if (situation === "full_body_activity") return "full_body";
  return "portrait";
}

function cropForSlot(width, height, slot) {
  const halfWidth = Math.floor(width / 2);
  const halfHeight = Math.floor(height / 2);
  const rightWidth = width - halfWidth;
  const bottomHeight = height - halfHeight;
  const inset = Math.max(4, Math.round(Math.min(width, height) * 0.006));
  const column = slot % 2;
  const row = Math.floor(slot / 2);
  const quadrantWidth = column === 0 ? halfWidth : rightWidth;
  const quadrantHeight = row === 0 ? halfHeight : bottomHeight;
  return {
    left: (column === 0 ? 0 : halfWidth) + inset,
    top: (row === 0 ? 0 : halfHeight) + inset,
    width: quadrantWidth - inset * 2,
    height: quadrantHeight - inset * 2,
  };
}

async function main() {
  if (!fs.existsSync(sourceManifestPath)) throw new Error(`Missing image manifest: ${sourceManifestPath}`);
  if (!fs.existsSync(sheetsDir)) throw new Error(`Missing contact-sheet folder: ${sheetsDir}`);

  const rows = readCsv(sourceManifestPath);
  const identities = new Map();
  for (const row of rows) {
    const slot = Number(row.image_slot);
    if (!/^AI-[FM]-\d{2}$/u.test(row.image_identity_key)) throw new Error(`Invalid image identity: ${row.image_identity_key}`);
    if (!Number.isInteger(slot) || slot < 0 || slot > 3) throw new Error(`Invalid image slot for ${row.image_identity_key}`);
    const group = identities.get(row.image_identity_key) || { rows: [], slots: new Set(), gender: row.gender };
    if (group.slots.has(slot)) throw new Error(`Duplicate slot ${slot} for ${row.image_identity_key}`);
    if (group.gender !== row.gender) throw new Error(`Mixed gender for ${row.image_identity_key}`);
    group.rows.push({ ...row, imageSlot: slot });
    group.slots.add(slot);
    identities.set(row.image_identity_key, group);
  }

  if (rows.length !== 80 || identities.size !== 20) {
    throw new Error(`Expected 80 image rows across 20 identities; found ${rows.length}/${identities.size}`);
  }

  fs.mkdirSync(poolDir, { recursive: true });
  const hostedRows = [];
  for (const [identityKey, group] of [...identities.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (group.slots.size !== 4) throw new Error(`${identityKey} must contain exactly four slots`);
    const sheetPath = path.join(sheetsDir, `${identityKey.toLowerCase()}.png`);
    if (!fs.existsSync(sheetPath)) throw new Error(`Missing approved contact sheet: ${sheetPath}`);
    const metadata = await sharp(sheetPath).metadata();
    const width = metadata.width || 0;
    const height = metadata.height || 0;
    if (width < 1000 || height < 1000) throw new Error(`${identityKey} contact sheet is too small: ${width}x${height}`);

    for (const row of group.rows.sort((a, b) => a.imageSlot - b.imageSlot)) {
      const outputPath = path.join(poolDir, row.filename);
      await sharp(sheetPath)
        .extract(cropForSlot(width, height, row.imageSlot))
        .resize(768, 960, { fit: "cover", position: "attention" })
        .webp({ quality: 80, effort: 6 })
        .toFile(outputPath);
      const bytes = fs.readFileSync(outputPath);
      hostedRows.push({
        filename: row.filename,
        identity_key: identityKey,
        image_slot: row.imageSlot,
        category: categoryFor(row.situation),
        presentation_gender: row.gender,
        country_scope: "global",
        tags: `disclosed_ai|shared_identity|kurdish_diaspora|${row.situation}|${identityKey.toLowerCase()}`,
        max_profile_assignments: 10,
        sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
        bytes: bytes.length,
      });
    }
  }

  const manifestColumns = [
    "filename", "identity_key", "image_slot", "category", "presentation_gender", "country_scope",
    "tags", "max_profile_assignments", "sha256", "bytes",
  ];
  const manifest = `${manifestColumns.join(",")}\n${hostedRows
    .map((row) => manifestColumns.map((column) => csvCell(row[column])).join(","))
    .join("\n")}\n`;
  fs.writeFileSync(hostedManifestPath, manifest, "utf8");
  fs.writeFileSync(publicManifestPath, manifest, "utf8");

  const totalBytes = hostedRows.reduce((total, row) => total + row.bytes, 0);
  console.log(JSON.stringify({
    ok: hostedRows.length === 80,
    identities: identities.size,
    images: hostedRows.length,
    femaleIdentities: [...identities.values()].filter((group) => group.gender === "female").length,
    maleIdentities: [...identities.values()].filter((group) => group.gender === "male").length,
    totalBytes,
    totalMiB: Number((totalBytes / 1024 / 1024).toFixed(2)),
    hostedManifestPath,
  }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
