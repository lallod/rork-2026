const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const lockDir = path.join(root, ".admin-next-build.lock");
const command = process.argv[2] || "next";
const args = process.argv.slice(3);

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function acquireLock() {
  const startedAt = Date.now();
  while (true) {
    try {
      fs.mkdirSync(lockDir);
      fs.writeFileSync(path.join(lockDir, "owner.txt"), `web-build:${process.pid}:${new Date().toISOString()}`);
      return;
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;

      const ageMs = Date.now() - (fs.statSync(lockDir).mtimeMs || 0);
      if (ageMs > 10 * 60 * 1000) {
        fs.rmSync(lockDir, { recursive: true, force: true });
        continue;
      }

      if (Date.now() - startedAt > 2 * 60 * 1000) {
        throw new Error("Timed out waiting for admin Next build lock.");
      }

      sleep(1000);
    }
  }
}

function releaseLock() {
  fs.rmSync(lockDir, { recursive: true, force: true });
}

acquireLock();
try {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    shell: true,
    stdio: "inherit",
    env: process.env,
  });
  process.exitCode = result.status ?? 1;
} finally {
  releaseLock();
}
