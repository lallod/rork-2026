const { spawnSync } = require("node:child_process");
const { mkdirSync } = require("node:fs");
const { join } = require("node:path");

const maxAttempts = 3;
const retryExitCodes = new Set([134, 2147483651, 3221226505]);
const defaultHeapOption = "--max-old-space-size=4096";
const defaultSemiSpaceOption = "--max-semi-space-size=128";
const localTmpDir = join(__dirname, "..", ".tmp");
const localMetroCacheDir = join(localTmpDir, "metro-cache");
mkdirSync(localMetroCacheDir, { recursive: true });

function withExpoMemoryOptions(value) {
  const existing = value?.trim() ?? "";
  const options = [existing];

  if (!existing.includes("--max-old-space-size")) {
    options.push(defaultHeapOption);
  }

  if (!existing.includes("--max-semi-space-size")) {
    options.push(defaultSemiSpaceOption);
  }

  return options.filter(Boolean).join(" ");
}

for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
  const env = {
    ...process.env,
    EXPO_PUBLIC_ALLOW_DEMO_ACCESS: process.env.RORK_WEB_SMOKE_ALLOW_DEMO_ACCESS ?? "false",
    EXPO_PUBLIC_ENABLE_E2E_AUTH: process.env.RORK_WEB_SMOKE_ENABLE_E2E_AUTH ?? "false",
    ...(process.env.RORK_WEB_SMOKE_REQUIRE_AUTH ? { EXPO_PUBLIC_REQUIRE_AUTH: process.env.RORK_WEB_SMOKE_REQUIRE_AUTH } : {}),
    NODE_OPTIONS: withExpoMemoryOptions(process.env.NODE_OPTIONS),
    TEMP: localTmpDir,
    TMP: localTmpDir,
    METRO_CACHE: localMetroCacheDir,
  };
  const args = ["expo", "export", "--platform", "web", "--max-workers", "1"];
  if (attempt === 1) {
    args.push("--clear");
  }

  const result = spawnSync("npx", args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    env,
  });
  const status = result.status ?? 1;

  if (status === 0) {
    process.exit(0);
  }

  if (!retryExitCodes.has(status) || attempt === maxAttempts) {
    process.exit(status);
  }

  console.warn(`Rork web smoke failed with ${status}; retrying (${attempt + 1}/${maxAttempts})...`);
}

process.exit(1);
