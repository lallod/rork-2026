#!/usr/bin/env node

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { rawReactNativePrimitives } = require('./lib/i18n-native-primitives.cjs');

const ROOT = path.resolve(__dirname, "..");
const EXPO_ROOT = path.join(ROOT, "rork-2026-main", "expo");
const LOCALIZED_COMPONENT_PATH = path.join(EXPO_ROOT, "components", "LocalizedText.tsx");
const SOURCE_ROOTS = ["app", "components", "contexts"];

function run(script) {
  execFileSync(process.execPath, [path.join(ROOT, "scripts", script)], {
    cwd: ROOT,
    stdio: "inherit",
  });
}

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return walk(fullPath);
    return /\.tsx?$/.test(entry.name) ? [fullPath] : [];
  });
}

function findRawReactNativePrimitives() {
  const violations = [];
  for (const sourceRoot of SOURCE_ROOTS) {
    for (const file of walk(path.join(EXPO_ROOT, sourceRoot))) {
      if (file === LOCALIZED_COMPONENT_PATH) continue;
      const source = fs.readFileSync(file, "utf8");
      const relative = path.relative(ROOT, file).replace(/\\/g, "/");
      const raw = rawReactNativePrimitives(relative, source);
      if (raw.length > 0) {
        violations.push(`${relative}: ${raw.join(", ")}`);
      }
    }
  }
  return violations;
}

run("i18n-inventory-isolation-check.cjs");
const { inventory } = require('./i18n-source-inventory-test.cjs');
run("i18n-catalog-portability-test.cjs");
run("i18n-native-primitives-check.cjs");
const worklist = inventory.read('translation-review-worklist.csv');
require('./i18n-active-review-test.cjs').review(worklist);
const { summary, missing } = require('./i18n-build-sorani-catalog.cjs').main({ worklist, checkOnly: true });

const primitiveViolations = findRawReactNativePrimitives();
const failures = [];

if (summary.activeSourcesMissing !== 0) {
  failures.push(`${summary.activeSourcesMissing} active app or backend source texts still lack Sorani coverage.`);
  failures.push(JSON.stringify(missing, null, 2));
}
if (summary.activeCoveragePercent !== 100) {
  failures.push(`Sorani coverage is ${summary.activeCoveragePercent}%, expected 100%.`);
}
if (summary.activeUserVisibleSources < 1500) {
  failures.push(`Coverage scope unexpectedly dropped to ${summary.activeUserVisibleSources} user-visible sources.`);
}
if (primitiveViolations.length > 0) {
  failures.push(`Raw React Native primitives bypass localization:\n${primitiveViolations.join("\n")}`);
}

if (failures.length > 0) {
  console.error(`Sorani i18n coverage check failed:\n${failures.join("\n")}`);
  process.exit(1);
}

console.log(
  `Sorani i18n coverage check passed: ${summary.activeUserVisibleSources} active app/backend texts, ` +
  `${summary.activeSourcesTranslatedDynamically} dynamic patterns, 0 missing.`,
);
