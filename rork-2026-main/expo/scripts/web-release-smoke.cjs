const { spawnSync } = require("node:child_process");
const { join } = require("node:path");

const projectRoot = join(__dirname, "..");

function run(scriptName, extraEnv = {}) {
  const result = spawnSync(process.execPath, [join(__dirname, scriptName)], {
    cwd: projectRoot,
    stdio: "inherit",
    env: {
      ...process.env,
      ...extraEnv,
    },
  });

  if ((result.status ?? 1) !== 0) {
    process.exit(result.status ?? 1);
  }
}

run("web-onboarding-fixture-check.cjs");

run("web-route-smoke.cjs", {
  RORK_ROUTE_SMOKE_ACCESS: "local",
});

run("web-interaction-smoke.cjs", {
  RORK_INTERACTION_SMOKE_ACCESS: "local",
  RORK_INTERACTION_SMOKE_COMPACT: "true",
  RORK_INTERACTION_SMOKE_SKIP_BUILD: "true",
});

console.log("Active release browser smoke passed: all registered routes and authenticated interaction scenarios completed.");
