const { spawnSync } = require("node:child_process");

const maxAttempts = 3;
const retryExitCodes = new Set([2147483651]);

for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
  const env = {
    ...process.env,
    NODE_OPTIONS: "--max-old-space-size=12288 --max-semi-space-size=256"
  };

  const result = spawnSync("expo", ["export", "--platform", "web", "--clear"], {
    stdio: "inherit",
    shell: true,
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
