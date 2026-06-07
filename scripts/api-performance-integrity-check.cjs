const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const apiSourceDir = path.join(root, "apps", "api", "src");
const ignoredDirs = new Set(["node_modules", "dist", "build", "coverage"]);
const failures = [];
const MAX_DIRECT_TAKE = 100;

function walk(dir, files = []) {
  if (!fs.existsSync(dir)) {
    return files;
  }

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!ignoredDirs.has(entry.name)) {
        walk(fullPath, files);
      }
      continue;
    }

    if (/\.(ts|tsx|js|cjs|mjs)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }

  return files;
}

function lineNumberForOffset(source, offset) {
  return source.slice(0, offset).split(/\r?\n/).length;
}

for (const filePath of walk(apiSourceDir)) {
  const source = fs.readFileSync(filePath, "utf8");
  const checkedRequestFields = [
    { field: "limit", parser: "parseListLimit" },
    { field: "offset", parser: "parseListOffset" },
  ];

  for (const { field, parser } of checkedRequestFields) {
    const directFieldPattern = new RegExp(`\\breq\\.(?:query|body)\\??\\.${field}\\b`, "g");

    for (const match of source.matchAll(directFieldPattern)) {
      const lineStart = source.lastIndexOf("\n", match.index) + 1;
      const lineEnd = source.indexOf("\n", match.index);
      const line = source.slice(lineStart, lineEnd === -1 ? source.length : lineEnd);

      if (!line.includes(`${parser}(`)) {
        failures.push(`${path.relative(root, filePath)}:${lineNumberForOffset(source, match.index)} reads ${match[0]} outside ${parser}.`);
      }
    }
  }

  const directTakePattern = /\btake:\s*(\d+)\b/g;
  for (const match of source.matchAll(directTakePattern)) {
    const value = Number(match[1]);
    if (value > MAX_DIRECT_TAKE) {
      failures.push(`${path.relative(root, filePath)}:${lineNumberForOffset(source, match.index)} uses hardcoded take: ${value}; use a bounded helper or a database aggregate instead.`);
    }
  }
}

if (failures.length > 0) {
  console.error("API performance integrity check failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("API performance integrity check passed: list limits and offsets are parsed through bounded helpers.");
