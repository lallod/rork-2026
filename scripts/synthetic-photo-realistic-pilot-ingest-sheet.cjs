#!/usr/bin/env node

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
const manifestPath = path.join(root, "docs", "synthetic-photo-realistic-pilot-manifest.csv");
const defaultOutDir = path.join(root, "sites", "synthetic-photo-pool-host", "public", "synthetic-pool-realistic-pilot");
const defaultSheetsDir = path.join(root, "docs", "assets", "synthetic-photo-pilot", "sheets");

function parseArgs(argv) {
  const args = { outDir: defaultOutDir, sheetsDir: defaultSheetsDir };
  for (let index = 2; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--sheet") {
      args.sheet = path.resolve(argv[index + 1] ?? "");
      index += 1;
    } else if (value === "--person-id") {
      args.personId = argv[index + 1] ?? "";
      index += 1;
    } else if (value === "--out-dir") {
      args.outDir = path.resolve(argv[index + 1] ?? "");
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

function readRows() {
  const lines = fs.readFileSync(manifestPath, "utf8").split(/\r?\n/).filter(Boolean);
  const header = parseCsvLine(lines[0] ?? "");
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return Object.fromEntries(header.map((key, index) => [key, values[index] ?? ""]));
  });
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.sheet || !fs.existsSync(args.sheet)) throw new Error("Use --sheet with an existing generated 2x2 image path.");
  if (!args.personId) throw new Error("Use --person-id from the pilot manifest.");

  const rows = readRows()
    .filter((row) => row.person_id === args.personId)
    .sort((a, b) => Number(a.image_slot) - Number(b.image_slot));
  if (rows.length !== 4) throw new Error(`${args.personId} must have exactly 4 manifest rows; found ${rows.length}.`);

  fs.mkdirSync(args.outDir, { recursive: true });
  fs.mkdirSync(args.sheetsDir, { recursive: true });

  const sheetCopy = path.join(args.sheetsDir, `${args.personId}-sheet.png`);
  fs.copyFileSync(args.sheet, sheetCopy);

  const metadata = await sharp(args.sheet).metadata();
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (width < 800 || height < 800) throw new Error(`Sheet is too small: ${width}x${height}.`);

  const halfWidth = Math.floor(width / 2);
  const halfHeight = Math.floor(height / 2);
  const crops = [
    { left: 0, top: 0, width: halfWidth, height: halfHeight },
    { left: halfWidth, top: 0, width: width - halfWidth, height: halfHeight },
    { left: 0, top: halfHeight, width: halfWidth, height: height - halfHeight },
    { left: halfWidth, top: halfHeight, width: width - halfWidth, height: height - halfHeight },
  ];

  for (const [index, row] of rows.entries()) {
    const outPath = path.join(args.outDir, row.filename);
    await sharp(args.sheet)
      .extract(crops[index])
      .resize(1024, 1280, { fit: "cover", position: "attention" })
      .webp({ quality: 86, effort: 6 })
      .toFile(outPath);
    console.log(outPath);
  }

  console.log(`Saved sheet copy: ${sheetCopy}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
