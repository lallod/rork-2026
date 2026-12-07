const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const imageDir = path.join(root, "rork-2026-main", "expo", "assets", "images");
const failures = [];
const maxWelcomeAssetBytes = 800 * 1024;
const maxWelcomeAssetsBytes = 12 * 1024 * 1024;

if (!fs.existsSync(imageDir)) {
  failures.push("Active app image directory is missing.");
}

const welcomeAssets = fs.existsSync(imageDir)
  ? fs.readdirSync(imageDir)
      .filter((name) => /^welcome-.*\.png$/i.test(name))
      .map((name) => {
        const absolutePath = path.join(imageDir, name);
        return { name, bytes: fs.statSync(absolutePath).size };
      })
  : [];

if (welcomeAssets.length === 0) {
  failures.push("No active welcome PNG assets were found.");
}

for (const asset of welcomeAssets) {
  if (asset.bytes > maxWelcomeAssetBytes) {
    failures.push(
      `${asset.name} is ${(asset.bytes / 1024 / 1024).toFixed(2)} MB; keep each welcome asset at or below 0.78 MB.`,
    );
  }
}

const totalBytes = welcomeAssets.reduce((sum, asset) => sum + asset.bytes, 0);
if (totalBytes > maxWelcomeAssetsBytes) {
  failures.push(
    `Welcome assets total ${(totalBytes / 1024 / 1024).toFixed(2)} MB; keep the set at or below 12 MB.`,
  );
}

if (failures.length > 0) {
  console.error("Active app asset budget check failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log(
  `Active app asset budget check passed: ${welcomeAssets.length} welcome assets total ${(totalBytes / 1024 / 1024).toFixed(2)} MB.`,
);
