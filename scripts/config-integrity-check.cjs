const fs = require("node:fs");
const path = require("node:path");

const activeAppOnly = process.argv.includes("--active-app");
const roots = activeAppOnly ? ["apps/web", "rork-2026-main/expo"] : ["apps/mobile", "rork-2026-main/expo"];
const extensions = new Set([".ts", ".tsx"]);
const ignoredDirectories = new Set([".expo", ".next", ".next-admin-live", ".next-admin-smoke", "dist", "node_modules", "scripts"]);
const hardcodedLocalUrlPattern = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?/;
const apiBaseEnvPattern = /\bprocess\.env\.EXPO_PUBLIC_[A-Z0-9_]*(?:API_URL|API_BASE_URL)\b/g;
const allowedApiBaseEnvFiles = new Set([
  ...(!activeAppOnly ? [path.normalize("apps/mobile/services/api.ts")] : []),
  path.normalize("rork-2026-main/expo/lib/api/client.ts"),
]);
const trackedEnvExampleFiles = [
  ".env.example",
  ...(!activeAppOnly ? ["apps/mobile/.env.example"] : []),
  "rork-2026-main/expo/.env.example",
];
const expoAppConfigFiles = [
  ...(!activeAppOnly ? [path.normalize("apps/mobile/app.json")] : []),
  path.normalize("rork-2026-main/expo/app.json"),
];
const easConfigFiles = [
  ...(!activeAppOnly ? [path.normalize("apps/mobile/eas.json")] : []),
  path.normalize("rork-2026-main/expo/eas.json"),
];
const dangerousPublicFlags = new Set([
  "EXPO_PUBLIC_ALLOW_DEMO_ACCESS",
  "EXPO_PUBLIC_ENABLE_DEMO_TOOLS",
  "EXPO_PUBLIC_ENABLE_E2E_AUTH",
  "EXPO_PUBLIC_PAYMENTS_ENABLED",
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
    const source = fs.readFileSync(file, "utf8");
    const match = hardcodedLocalUrlPattern.exec(source);
    if (match) {
      failures.push({
        file,
        line: lineNumberForIndex(source, match.index),
        value: match[0],
      });
    }

    if (!allowedApiBaseEnvFiles.has(path.normalize(file))) {
      let envMatch;
      while ((envMatch = apiBaseEnvPattern.exec(source))) {
        failures.push({
          file,
          line: lineNumberForIndex(source, envMatch.index),
          value: envMatch[0],
        });
      }
      apiBaseEnvPattern.lastIndex = 0;
    }
  }
}

for (const file of trackedEnvExampleFiles) {
  if (!fs.existsSync(file)) {
    continue;
  }

  const source = fs.readFileSync(file, "utf8");
  const lines = source.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*["']?([^"'\s#]+)["']?/);
    if (!match || !dangerousPublicFlags.has(match[1])) {
      continue;
    }

    if (match[2].toLowerCase() === "true") {
      failures.push({
        file,
        line: index + 1,
        value: `${match[1]} must default to false in tracked env examples`,
      });
    }
  }
}

const expoIdentifiers = new Map();
for (const file of expoAppConfigFiles) {
  if (!fs.existsSync(file)) {
    continue;
  }

  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  const expo = parsed.expo ?? {};
  const identifiers = {
    slug: expo.slug,
    scheme: expo.scheme,
    iosBundleIdentifier: expo.ios?.bundleIdentifier,
    androidPackage: expo.android?.package,
  };

  for (const [key, value] of Object.entries(identifiers)) {
    if (typeof value !== "string" || value.trim().length === 0) {
      failures.push({
        file,
        line: 1,
        value: `missing Expo ${key}`,
      });
      continue;
    }

    const identifierKey = `${key}:${value.trim()}`;
    const existingFile = expoIdentifiers.get(identifierKey);
    if (existingFile) {
      failures.push({
        file,
        line: 1,
        value: `duplicate Expo ${key} "${value}" also used by ${existingFile}`,
      });
      continue;
    }

    expoIdentifiers.set(identifierKey, file);
  }
}

for (const file of easConfigFiles) {
  if (!fs.existsSync(file)) {
    continue;
  }

  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const profileName of ["preview", "production"]) {
    const env = parsed.build?.[profileName]?.env ?? {};
    if (env.EXPO_PUBLIC_REQUIRE_AUTH !== "true") {
      failures.push({
        file,
        line: 1,
        value: `${profileName} build must set EXPO_PUBLIC_REQUIRE_AUTH=true`,
      });
    }
    const expectedInviteGate = "false";
    if (file.includes("rork-2026-main") && env.EXPO_PUBLIC_REQUIRE_BETA_INVITE !== expectedInviteGate) {
      failures.push({
        file,
        line: 1,
        value: `${profileName} build must set EXPO_PUBLIC_REQUIRE_BETA_INVITE=${expectedInviteGate}`,
      });
    }
    if (file.includes("rork-2026-main") && env.EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED !== "true") {
      failures.push({
        file,
        line: 1,
        value: `${profileName} build must set EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED=true`,
      });
    }

    for (const flag of dangerousPublicFlags) {
      if (env[flag] === "true") {
        failures.push({
          file,
          line: 1,
          value: `${profileName} build must not set ${flag}=true`,
        });
      }
    }
  }
}

if (failures.length > 0) {
  console.error("Config integrity check failed: unsafe frontend runtime config usage.");
  for (const failure of failures) {
    console.error(`${failure.file}:${failure.line} ${failure.value}`);
  }
  process.exit(1);
}

console.log("Config integrity check passed: no hardcoded localhost URLs in frontend runtime code.");
