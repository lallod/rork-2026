const { spawnSync } = require("node:child_process");

const maxAttempts = 3;
const retryExitCodes = new Set([134, 2147483651]);
const defaultHeapOption = "--max-old-space-size=3072";
const defaultSemiSpaceOption = "--max-semi-space-size=128";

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
    NODE_OPTIONS: withExpoMemoryOptions(process.env.NODE_OPTIONS),
    EXPO_PUBLIC_API_URL: "",
    EXPO_PUBLIC_REQUIRE_AUTH: "false",
    EXPO_PUBLIC_ENABLE_DEMO_TOOLS: "true",
    EXPO_PUBLIC_ENABLE_E2E_AUTH: "true"
  };
  const args = ["exec", "expo", "export", "--platform", "web", "--max-workers", "1"];
  if (attempt === 1) {
    args.push("--clear");
  }

  const result = spawnSync("pnpm", args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    env
  });
  const status = result.status ?? 1;

  if (status === 0) {
    process.exit(0);
  }

  if (!retryExitCodes.has(status) || attempt === maxAttempts) {
    process.exit(status);
  }

  console.warn(`Expo web smoke failed with ${status}; retrying (${attempt + 1}/${maxAttempts})...`);
}

process.exit(1);
