const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const roots = ["apps", "rork-2026-main", "scripts"];
const extensions = new Set([".ts", ".tsx", ".js", ".cjs", ".md", ".json"]);
const ignoredDirectories = new Set(["node_modules", ".expo", ".next", "dist", "build", "coverage"]);
const secretPatterns = [
  { name: "Stripe key", pattern: /\b(?:sk|pk)_(?:live|test)_[0-9A-Za-z]{16,}\b/g },
  { name: "Firebase API key", pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g },
  { name: "Private key block", pattern: /-----BEGIN (?:RSA |OPENSSH |EC |DSA |)PRIVATE KEY-----/g },
  { name: "Hardcoded JWT_SECRET assignment", pattern: /\bJWT_SECRET\s*=\s*["'][^"']{12,}["']/g },
  { name: "Hardcoded DATABASE_URL assignment", pattern: /\bDATABASE_URL\s*=\s*["']postgres(?:ql)?:\/\/[^"']+["']/g },
];
const authTokenStorageKeyPattern = /["'](?:kurdlove-api-token|kurdlove\.authToken)["']/g;
const allowedAuthTokenStorageFiles = new Set([
  path.normalize("apps/mobile/services/auth-token.ts"),
  path.normalize("rork-2026-main/expo/lib/api/client.ts"),
  path.normalize("apps/mobile/scripts/web-route-smoke.cjs"),
  path.normalize("apps/mobile/scripts/web-interaction-smoke.cjs"),
  path.normalize("rork-2026-main/expo/scripts/web-route-smoke.cjs"),
  path.normalize("rork-2026-main/expo/scripts/web-interaction-smoke.cjs"),
]);

function walk(directory, files = []) {
  if (!fs.existsSync(directory)) {
    return files;
  }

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

try {
  const trackedEnvFiles = execFileSync("git", ["ls-files", "--", "*.env", "*.env.*"], { encoding: "utf8" })
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((file) => !file.endsWith(".env.example"));

  for (const file of trackedEnvFiles) {
    failures.push({
      file,
      line: 1,
      name: "Tracked environment file",
      value: "Only .env.example files should be tracked",
    });
  }
} catch {
  failures.push({
    file: "git",
    line: 1,
    name: "Git environment file check failed",
    value: "Could not verify tracked .env files",
  });
}

for (const root of roots) {
  for (const file of walk(root)) {
    const source = fs.readFileSync(file, "utf8");
    for (const { name, pattern } of secretPatterns) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(source))) {
        failures.push({
          file,
          line: lineNumberForIndex(source, match.index),
          name,
          value: match[0].slice(0, 80),
        });
      }
    }

    if (!allowedAuthTokenStorageFiles.has(path.normalize(file))) {
      authTokenStorageKeyPattern.lastIndex = 0;
      let match;
      while ((match = authTokenStorageKeyPattern.exec(source))) {
        failures.push({
          file,
          line: lineNumberForIndex(source, match.index),
          name: "Direct auth token storage key access",
          value: match[0],
        });
      }
    }
  }
}

if (failures.length > 0) {
  console.error("Secrets integrity check failed: possible hardcoded secret found.");
  for (const failure of failures) {
    console.error(`${failure.file}:${failure.line} ${failure.name}: ${failure.value}`);
  }
  process.exit(1);
}

console.log("Secrets integrity check passed: no obvious hardcoded secrets found.");
