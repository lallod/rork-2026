const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { scanSource } = require("./lib/secrets-scan-policy.cjs");

const activeAppOnly = process.argv.includes("--active-app");
const roots = activeAppOnly ? ["apps/web", "rork-2026-main", "scripts", "supabase"] : ["apps", "rork-2026-main", "scripts"];
const extensions = new Set([".ts", ".tsx", ".js", ".cjs", ".md", ".json"]);
const ignoredDirectories = new Set(["node_modules", ".expo", ".next", ".next-admin-live", ".next-admin-smoke", "dist", "build", "coverage"]);
const allowedAuthTokenStorageFiles = new Set([
  ...(!activeAppOnly ? [path.normalize("apps/mobile/services/auth-token.ts")] : []),
  path.normalize("rork-2026-main/expo/lib/api/client.ts"),
  ...(!activeAppOnly ? [
    path.normalize("apps/mobile/scripts/web-route-smoke.cjs"),
    path.normalize("apps/mobile/scripts/web-interaction-smoke.cjs"),
  ] : []),
  path.normalize("rork-2026-main/expo/scripts/web-route-smoke.cjs"),
  path.normalize("rork-2026-main/expo/scripts/web-interaction-smoke.cjs"),
  path.normalize("scripts/active-app-accessibility-scan.cjs"),
  path.normalize("scripts/client-session-race-check.cjs"),
  // Actual auth adapter tested only against isolated in-memory stores and fabricated tokens.
  path.normalize("scripts/api-auth-storage-check.cjs"),
  // Isolated API-browser fixture with fabricated credentials and intercepted HTTP requests.
  path.normalize("scripts/message-pagination-visual-check.cjs"),
]);
const allowedFirebaseClientConfigFiles = new Set([
  path.normalize("rork-2026-main/expo/google-services.json"),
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

const failures = [];
const files = roots.flatMap((root) => walk(root));
const temporaryFiles = files.filter((file) => path.normalize(file).split(path.sep).includes(".tmp"));
let ignoredTemporaryFiles = new Set();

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
  failures.push({ file: ".git", line: 1, name: "Could not verify tracked environment files" });
}

if (temporaryFiles.length) {
  try {
    const ignored = execFileSync("git", ["check-ignore", "--stdin", "-z"], {
      encoding: "utf8", input: `${temporaryFiles.join("\0")}\0`, windowsHide: true,
    });
    ignoredTemporaryFiles = new Set(ignored.split("\0").filter(Boolean).map((file) => path.normalize(file)));
  } catch (error) {
    // Exit 1 means no input path is ignored; tracked temporary files stay subject to the rule.
    if (error.status !== 1) failures.push({ file: ".git", line: 1, name: "Could not verify temporary-file scope" });
  }
}

for (const file of files) {
  const findings = scanSource(fs.readFileSync(file, "utf8"), {
    allowedFirebaseClientConfig: allowedFirebaseClientConfigFiles.has(path.normalize(file)),
    allowedTokenStorage: allowedAuthTokenStorageFiles.has(path.normalize(file)),
    ignoredTemporaryFile: ignoredTemporaryFiles.has(path.normalize(file)),
  });
  failures.push(...findings.map((finding) => ({ file, ...finding })));
}

if (failures.length > 0) {
  console.error("Secrets integrity check failed: secret or auth-storage policy findings.");
  for (const failure of failures) {
    console.error(`${failure.file}:${failure.line} ${failure.name}: [value withheld]`);
  }
  process.exit(1);
}

console.log("Secrets integrity check passed: no obvious hardcoded secrets found.");
console.log(`${files.length} source files scanned; secret patterns also checked in ${ignoredTemporaryFiles.size} Git-ignored temporary files. Only the app auth-storage architecture rule excludes those temporary files.`);
