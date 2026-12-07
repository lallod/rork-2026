#!/usr/bin/env node

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);

function argValue(name, fallback = "") {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1] || fallback;
}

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

function readManifest(filePath) {
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/u).filter(Boolean);
  const columns = parseCsvLine(lines[0] || "");
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return Object.fromEntries(columns.map((column, index) => [column, values[index] || ""]));
  });
}

async function fetchWithTimeout(url, timeoutMs = 20_000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timeout);
  }
}

async function checkRow(baseUrl, row) {
  const url = `${baseUrl}/${encodeURI(row.filename).replace(/'/g, "%27")}`;
  try {
    const response = await fetchWithTimeout(url);
    const bytes = Buffer.from(await response.arrayBuffer());
    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    const cacheControl = String(response.headers.get("cache-control") || "").toLowerCase();
    const hash = crypto.createHash("sha256").update(bytes).digest("hex");
    const failures = [];
    if (response.status !== 200) failures.push(`status ${response.status}`);
    if (!contentType.startsWith("image/webp")) failures.push(`content-type ${contentType || "missing"}`);
    if (!bytes.length) failures.push("empty response");
    if (bytes.length !== Number(row.bytes)) failures.push(`bytes ${bytes.length}/${row.bytes}`);
    if (hash !== row.sha256) failures.push("sha256 mismatch");
    if (!cacheControl.includes("max-age=31536000") || !cacheControl.includes("immutable")) {
      failures.push(`cache-control ${cacheControl || "missing"}`);
    }
    return { filename: row.filename, ok: failures.length === 0, failures };
  } catch (error) {
    return { filename: row.filename, ok: false, failures: [error?.message || String(error)] };
  }
}

async function main() {
  const baseUrl = String(argValue("--base-url")).replace(/\/+$/u, "");
  const manifestArg = argValue("--manifest", "docs/bashur-50-hosted-manifest.csv");
  if (!/^https:\/\//iu.test(baseUrl)) throw new Error("--base-url must be a public HTTPS URL.");
  const manifestPath = path.resolve(process.cwd(), manifestArg);
  if (!fs.existsSync(manifestPath)) throw new Error(`Missing manifest: ${manifestPath}`);

  const rows = readManifest(manifestPath);
  if (rows.length !== 200) throw new Error(`Expected 200 manifest rows; found ${rows.length}.`);
  const failures = [];
  const concurrency = 8;
  let completed = 0;

  for (let index = 0; index < rows.length; index += concurrency) {
    const results = await Promise.all(rows.slice(index, index + concurrency).map((row) => checkRow(baseUrl, row)));
    failures.push(...results.filter((result) => !result.ok));
    completed += results.length;
    if (completed % 40 === 0 || completed === rows.length) console.log(`checked ${completed}/${rows.length}`);
  }

  if (failures.length) {
    console.error(JSON.stringify({
      ok: false,
      checked: rows.length,
      failed: failures.length,
      sampleFailures: failures.slice(0, 10),
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  console.log(JSON.stringify({
    ok: true,
    baseUrl,
    checked: rows.length,
    status200: rows.length,
    webpContentType: rows.length,
    hashesMatched: rows.length,
    byteCountsMatched: rows.length,
    immutableCacheHeaders: rows.length,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
