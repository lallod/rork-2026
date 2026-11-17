const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const failures = [];

function readJson(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    failures.push(`Missing app config: ${relativePath}`);
    return null;
  }

  try {
    return JSON.parse(fs.readFileSync(absolutePath, "utf8"));
  } catch (error) {
    failures.push(`Invalid JSON in ${relativePath}: ${error.message}`);
    return null;
  }
}

function assertPng(relativeAppDir, assetPath, label) {
  if (!assetPath) {
    failures.push(`${label} is not configured`);
    return;
  }

  const normalizedPath = assetPath.replace(/^\.\//, "").replaceAll("/", path.sep);
  const absolutePath = path.join(root, relativeAppDir, normalizedPath);
  if (!fs.existsSync(absolutePath)) {
    failures.push(`${label} points to missing file: ${path.join(relativeAppDir, normalizedPath)}`);
    return;
  }

  const stats = fs.statSync(absolutePath);
  if (stats.size < 8) {
    failures.push(`${label} is too small to be a valid PNG: ${path.join(relativeAppDir, normalizedPath)}`);
    return;
  }

  const signature = fs.readFileSync(absolutePath).subarray(0, 8).toString("hex");
  if (signature !== "89504e470d0a1a0a") {
    failures.push(`${label} must be a PNG file: ${path.join(relativeAppDir, normalizedPath)}`);
  }
}

function checkExpoApp(label, relativeAppDir, appJsonPath) {
  const expo = readJson(appJsonPath)?.expo;
  if (!expo) {
    failures.push(`${label} app.json must contain expo config`);
    return;
  }

  assertPng(relativeAppDir, expo.icon, `${label} icon`);
  const splashPlugin = expo.plugins?.find((plugin) => Array.isArray(plugin) && plugin[0] === "expo-splash-screen");
  const splash = splashPlugin?.[1];
  assertPng(relativeAppDir, splash?.image ?? expo.splash?.image, `${label} splash image`);
  for (const [variant, config] of Object.entries({
    dark: splash?.dark,
    ios: splash?.ios,
    android: splash?.android,
    iosDark: splash?.ios?.dark,
    androidDark: splash?.android?.dark,
  })) {
    if (config?.image) assertPng(relativeAppDir, config.image, `${label} ${variant} splash image`);
  }
  assertPng(relativeAppDir, expo.android?.adaptiveIcon?.foregroundImage, `${label} Android adaptive icon`);
  assertPng(relativeAppDir, expo.web?.favicon, `${label} web favicon`);
}

async function main() {
  checkExpoApp("Production mobile", "rork-2026-main/expo", "rork-2026-main/expo/app.json");
  const { checkBrandAssets } = require("./native-brand-assets.cjs");
  failures.push(...await checkBrandAssets());
  if (failures.length > 0) {
    console.error("Native asset readiness check failed:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
    return;
  }
  console.log("Native asset readiness check passed: active app assets have the correct brand, dimensions, alpha treatment and license notice.");
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
