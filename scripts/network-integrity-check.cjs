const fs = require("node:fs");
const path = require("node:path");

const roots = ["apps/mobile", "rork-2026-main/expo"];
const extensions = new Set([".ts", ".tsx"]);
const ignoredDirectories = new Set([".expo", ".next", "dist", "node_modules", "scripts"]);
const allowedFetchFiles = new Set([
  path.normalize("apps/mobile/services/api.ts"),
  path.normalize("apps/mobile/services/firebase/auth.ts"),
  path.normalize("rork-2026-main/expo/lib/api/client.ts"),
  path.normalize("rork-2026-main/expo/lib/media/uploadMedia.ts"),
]);
const allowedAuthorizationFiles = new Set([
  path.normalize("apps/mobile/services/api.ts"),
  path.normalize("rork-2026-main/expo/lib/api/client.ts"),
]);
const restrictedFetchFiles = new Map([
  [path.normalize("rork-2026-main/expo/lib/media/uploadMedia.ts"), /\bfetch\s*\(\s*uri\s*\)/],
]);

function walk(directory, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (ignoredDirectories.has(entry.name)) {
      continue;
    }

    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, files);
    } else if (extensions.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files;
}

function lineNumberForIndex(source, index) {
  return source.slice(0, index).split(/\r?\n/).length;
}

const failures = [];

for (const root of roots) {
  if (!fs.existsSync(root)) {
    continue;
  }

  for (const file of walk(root)) {
    const normalizedFile = path.normalize(file);
    const source = fs.readFileSync(file, "utf8");

    if (!allowedAuthorizationFiles.has(normalizedFile)) {
      const authorizationMatcher = /\bAuthorization\b|`Bearer\s+\$\{/g;
      let authorizationMatch;
      while ((authorizationMatch = authorizationMatcher.exec(source))) {
        failures.push({
          file,
          line: lineNumberForIndex(source, authorizationMatch.index),
        });
      }
    }

    if (restrictedFetchFiles.has(normalizedFile)) {
      const allowedPattern = restrictedFetchFiles.get(normalizedFile);
      const allFetchMatcher = /\bfetch\s*\(/g;
      let match;
      while ((match = allFetchMatcher.exec(source))) {
        const fetchExpression = source.slice(match.index, match.index + 80);
        if (!allowedPattern?.test(fetchExpression)) {
          failures.push({
            file,
            line: lineNumberForIndex(source, match.index),
          });
        }
      }
      continue;
    }

    if (allowedFetchFiles.has(normalizedFile)) {
      continue;
    }

    const matcher = /\bfetch\s*\(/g;
    let match;
    while ((match = matcher.exec(source))) {
      failures.push({
        file,
        line: lineNumberForIndex(source, match.index),
      });
    }
  }
}

if (failures.length > 0) {
  console.error("Network integrity check failed: direct fetch found outside approved API/media clients.");
  for (const failure of failures) {
    console.error(`${failure.file}:${failure.line}`);
  }
  process.exit(1);
}

console.log("Network integrity check passed: frontend fetch calls stay inside approved clients.");
