const { spawnSync } = require("node:child_process");
const http = require("node:http");

const port = Number(process.env.ADMIN_PORT || 3000);

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    shell: true,
    stdio: "inherit",
    env: process.env,
  });
  return result.status === 0;
}

function isAdminServerReachable() {
  return new Promise((resolve) => {
    const request = http.get(`http://127.0.0.1:${port}/admin`, { timeout: 3000 }, (response) => {
      response.resume();
      response.on("end", () => resolve(response.statusCode === 200));
    });
    request.on("timeout", () => {
      request.destroy();
      resolve(false);
    });
    request.on("error", () => resolve(false));
  });
}

async function waitForAdminServer() {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (await isAdminServerReachable()) return true;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}

async function main() {
  const guardOk = run("pnpm", ["admin:guard"]);
  if (!guardOk) process.exit(1);

  const reachable = await waitForAdminServer();
  if (!reachable) {
    console.error(`Admin static guard passed, but live admin is not running on http://127.0.0.1:${port}/admin.`);
    console.error("Start it with: pnpm admin:dev");
    process.exit(1);
  }

  const liveOk = run("pnpm", ["admin:live-check"]);
  if (!liveOk) process.exit(1);
  console.log("Admin status passed: static guard and live admin are healthy.");
}

main().catch((error) => {
  console.error("Admin status check failed:");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
