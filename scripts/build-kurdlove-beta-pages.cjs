#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const sourceDir = path.join(root, "rork-2026-main", "expo", "dist");
const outputDir = path.join(root, ".tmp", "kurdlove-beta-pages");
const noticeSource = path.join(root, "rork-2026-main", "expo", "assets", "legal", "third_party_notices.json");
const noticePath = "legal/third-party-notices.json";
const textExtensions = new Set([".css", ".html", ".js", ".json", ".map", ".txt"]);
const sourceAssetSegment = "/node_modules/";
const hostedAssetSegment = "/vendor_modules/";

function normalizePath(value) {
  return String(value).replaceAll("\\", "/");
}

function outputRelativePath(relativePath) {
  return normalizePath(relativePath)
    .split("/")
    .map((segment) => segment === "node_modules" ? "vendor_modules" : segment)
    .join("/");
}

function listFiles(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFiles(entryPath));
    } else if (entry.isFile()) {
      files.push(entryPath);
    }
  }
  return files;
}

function isTextFile(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  const basename = path.basename(filePath);
  return textExtensions.has(extension) || basename === "_headers" || basename === "_redirects";
}

if (!fs.existsSync(path.join(sourceDir, "index.html"))) {
  console.error("KurdLove Expo web output is missing. Run `cd rork-2026-main/expo && npm run web:smoke` first.");
  process.exit(1);
}

let noticeBytes;
try {
  noticeBytes = fs.readFileSync(noticeSource);
  const notice = JSON.parse(noticeBytes.toString("utf8"));
  if (notice.format !== "kurdlove.third-party-notices.v1" || !Array.isArray(notice.components) || !notice.components.length || !Array.isArray(notice.documents) || !notice.documents.length) {
    throw new Error("Invalid third-party notice payload");
  }
  const exportedNotice = path.join(sourceDir, ...noticePath.split("/"));
  if (fs.existsSync(exportedNotice) && !fs.readFileSync(exportedNotice).equals(noticeBytes)) {
    throw new Error("The exported third-party notice payload differs from the source payload");
  }
} catch {
  console.error("KurdLove third-party notices are missing, invalid or stale. Existing output was not replaced.");
  process.exit(1);
}

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });

const sourceFiles = listFiles(sourceDir);
let rewrittenFiles = 0;
let relocatedFiles = 0;

for (const sourceFile of sourceFiles) {
  const relativePath = normalizePath(path.relative(sourceDir, sourceFile));
  const hostedRelativePath = outputRelativePath(relativePath);
  const destination = path.join(outputDir, ...hostedRelativePath.split("/"));
  fs.mkdirSync(path.dirname(destination), { recursive: true });

  if (!isTextFile(sourceFile)) {
    fs.copyFileSync(sourceFile, destination);
  } else {
    const original = fs.readFileSync(sourceFile, "utf8");
    const rewritten = original
      .replaceAll(sourceAssetSegment, hostedAssetSegment)
      .replaceAll("\\\\node_modules\\\\", "\\\\vendor_modules\\\\");
    fs.writeFileSync(destination, rewritten);
    if (rewritten !== original) rewrittenFiles += 1;
  }

  if (hostedRelativePath !== relativePath) relocatedFiles += 1;
}

// Native asset plugins do not copy resources into Expo web exports.
// Preserve legal text bytes instead of applying vendor asset path rewrites.
const noticeDestination = path.join(outputDir, ...noticePath.split("/"));
fs.mkdirSync(path.dirname(noticeDestination), { recursive: true });
fs.writeFileSync(noticeDestination, noticeBytes);

const outputFiles = listFiles(outputDir);
const failures = [];

const expectedFileCount = sourceFiles.length + (sourceFiles.some((file) => normalizePath(path.relative(sourceDir, file)) === noticePath) ? 0 : 1);
if (outputFiles.length !== expectedFileCount) {
  failures.push(`File count changed during packaging (${expectedFileCount} expected, ${outputFiles.length} packaged).`);
}
if (!fs.readFileSync(noticeDestination).equals(noticeBytes)) {
  failures.push("Third-party notice bytes changed during packaging.");
}

for (const outputFile of outputFiles) {
  const relativePath = normalizePath(path.relative(outputDir, outputFile));
  if (relativePath.split("/").includes("node_modules")) {
    failures.push(`Cloudflare-ignored path remains: ${relativePath}`);
  }
  if (isTextFile(outputFile) && relativePath !== noticePath) {
    const contents = fs.readFileSync(outputFile, "utf8");
    if (contents.includes(sourceAssetSegment) || contents.includes("\\\\node_modules\\\\")) {
      failures.push(`Unrewritten node_modules asset reference remains: ${relativePath}`);
    }
  }
}

const requiredFiles = [
  "index.html",
  "_headers",
  "_redirects",
  noticePath,
];

// Workspace exports can prefix vendor paths; only fonts actually bundled are required.
const exportedFonts = sourceFiles.filter((file) => path.extname(file).toLowerCase() === ".ttf");
if (!exportedFonts.some((file) => /^FontAwesome\.[a-f0-9]+\.ttf$/i.test(path.basename(file)))) {
  failures.push("The exported FontAwesome icon font is missing.");
}
requiredFiles.push(...exportedFonts.map((file) => outputRelativePath(path.relative(sourceDir, file))));

for (const requiredFile of requiredFiles) {
  if (!fs.existsSync(path.join(outputDir, ...requiredFile.split("/")))) {
    failures.push(`Required packaged file is missing: ${requiredFile}`);
  }
}

if (relocatedFiles === 0 || rewrittenFiles === 0) {
  failures.push("Expo vendor assets were not relocated and rewritten; the export format may have changed.");
}

if (failures.length) {
  console.error("KurdLove Cloudflare Pages packaging failed:");
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

const totalBytes = outputFiles.reduce((sum, filePath) => sum + fs.statSync(filePath).size, 0);
console.log(`KurdLove Cloudflare Pages package ready: ${outputFiles.length} files, ${relocatedFiles} vendor assets relocated, ${rewrittenFiles} bundle(s) rewritten, ${(totalBytes / 1024 / 1024).toFixed(2)} MiB.`);
console.log(outputDir);
