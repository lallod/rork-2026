#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
const IMAGE_EXTENSIONS = new Set([".avif", ".jpg", ".jpeg", ".png", ".webp"]);

function argValue(name, fallback = "") {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1] || fallback;
}

function hasFlag(name) {
  return args.includes(name);
}

function printHelp() {
  console.log(`Usage:
  node scripts/synthetic-photo-pool-verify-host.cjs --base-url https://your-host.com/synthetic-pool-realistic-pilot --manifest docs/synthetic-photo-pool-realistic-pilot-hosted-manifest.csv
  node scripts/synthetic-photo-pool-verify-host.cjs --base-url https://your-host.com/synthetic-pool-realistic-pilot --dir sites/synthetic-photo-pool-host/public/synthetic-pool-realistic-pilot

Options:
  --base-url <url>   Public HTTPS URL where the pool files are hosted.
  --manifest <path>  CSV with a filename column.
  --dir <path>       Local folder to scan when no manifest is provided.
  --sample N         Number of images to verify. Defaults to 24. Use --all to verify every row.
  --all              Verify every manifest row.

This script does not write to Supabase. It only checks that hosted synthetic pool images are reachable.
`);
}

if (hasFlag("--help") || hasFlag("-h")) {
  printHelp();
  process.exit(0);
}

function cleanBaseUrl(value) {
  const trimmed = String(value || "").trim().replace(/\/+$/, "");
  if (!/^https:\/\//i.test(trimmed)) {
    throw new Error("--base-url must be an HTTPS URL.");
  }
  return trimmed;
}

function isPlaceholderHost(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === "example.com" || host === "example.org" || host === "example.net" || host.endsWith(".test") || host.endsWith(".localhost");
  } catch {
    return true;
  }
}

function numberValue(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function csvCells(line) {
  const cells = [];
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
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function readManifest(filePath) {
  const absolute = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(absolute)) throw new Error(`Manifest not found: ${absolute}`);

  const lines = fs.readFileSync(absolute, "utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const header = csvCells(lines[0] || "").map((cell) => cell.toLowerCase());
  const filenameIndex = header.indexOf("filename");
  if (filenameIndex === -1) throw new Error("Manifest must include a filename column.");

  return lines.slice(1).map((line) => {
    const filename = String(csvCells(line)[filenameIndex] || "").trim().replace(/^\/+/, "");
    if (!filename) throw new Error("Manifest row is missing filename.");
    if (!IMAGE_EXTENSIONS.has(path.extname(filename).toLowerCase())) {
      throw new Error(`Unsupported image extension: ${filename}`);
    }
    return filename;
  });
}

function scanDirectory(dirPath) {
  const absolute = path.resolve(process.cwd(), dirPath);
  if (!fs.existsSync(absolute)) throw new Error(`Directory not found: ${absolute}`);

  return fs.readdirSync(absolute, { withFileTypes: true })
    .filter((entry) => entry.isFile() && IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

function pickEvenSample(rows, sampleSize) {
  if (sampleSize >= rows.length) return rows;
  const picked = [];
  const last = rows.length - 1;
  for (let index = 0; index < sampleSize; index += 1) {
    picked.push(rows[Math.round((index * last) / (sampleSize - 1))]);
  }
  return [...new Set(picked)];
}

async function verifyImage(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Range: "bytes=0-2047" },
      signal: controller.signal,
    });
    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    const okStatus = response.status === 200 || response.status === 206;
    const okType = contentType.startsWith("image/");
    await response.arrayBuffer();
    return { ok: okStatus && okType, status: response.status, contentType };
  } catch (error) {
    return { ok: false, status: "network-error", contentType: error?.message || "unknown error" };
  } finally {
    clearTimeout(timeout);
  }
}

async function main() {
  const baseUrl = cleanBaseUrl(argValue("--base-url", process.env.SYNTHETIC_PHOTO_POOL_BASE_URL || ""));
  const manifestPath = argValue("--manifest");
  const dirPath = argValue("--dir", "sites/synthetic-photo-pool-host/public/synthetic-pool-realistic-pilot");
  const filenames = manifestPath ? readManifest(manifestPath) : scanDirectory(dirPath);
  const requestedSample = Math.max(1, numberValue(argValue("--sample", "24"), 24));
  const selected = hasFlag("--all") ? filenames : pickEvenSample(filenames, requestedSample);

  if (isPlaceholderHost(baseUrl)) {
    throw new Error("Use a real hosted base URL, not a placeholder domain.");
  }

  console.log("Synthetic hosted photo pool host verification");
  console.log(`- manifest rows: ${filenames.length}`);
  console.log(`- base URL: ${baseUrl}`);
  console.log(`- checking: ${selected.length} image${selected.length === 1 ? "" : "s"}`);

  const failures = [];
  for (const filename of selected) {
    const url = `${baseUrl}/${encodeURI(filename).replace(/'/g, "%27")}`;
    const result = await verifyImage(url);
    if (!result.ok) {
      failures.push({ filename, url, ...result });
      console.log(`x ${filename} (${result.status}, ${result.contentType})`);
      continue;
    }
    console.log(`ok ${filename}`);
  }

  if (failures.length) {
    console.log(`\nHost verification failed for ${failures.length} image${failures.length === 1 ? "" : "s"}.`);
    console.log("Fix the public host before importing these URLs into Supabase.");
    process.exitCode = 1;
    return;
  }

  console.log("\nHost verification passed.");
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
