#!/usr/bin/env node

const { spawnSync } = require("node:child_process");

function runStep(name, args) {
  console.log(`\n=== ${name} ===`);
  return spawnSync("pnpm", args, {
    cwd: process.cwd(),
    encoding: "utf8",
    shell: true,
    stdio: "inherit",
  });
}

const dataReport = runStep("Launch data report", ["launch:data-report"]);
const operatorReport = runStep("Launch operator report", ["launch:operator-report"]);

if (operatorReport.status !== 0) {
  process.exit(operatorReport.status ?? 1);
}

if (dataReport.status !== 0) {
  console.error("\nLaunch refresh report finished with production data blockers. The operator report was still updated.");
  process.exit(dataReport.status ?? 1);
}

console.log("\nLaunch refresh report passed: data report and operator report are up to date.");
