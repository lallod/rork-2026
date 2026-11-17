const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const { evaluate, loadSource } = require("./lib/isolated-source-test.cjs");

const root = path.resolve(__dirname, "..");
const app = "rork-2026-main/expo";
const assets = [
  { file: "assets/images/icon.png", size: 1024, badge: 0.74, opaque: true },
  { file: "assets/images/adaptive-icon.png", size: 1024, badge: 0.58, opaque: false },
  { file: "assets/images/splash-icon.png", size: 1024, badge: 0.58, opaque: false },
  { file: "assets/images/favicon.png", size: 48, badge: 0.88, opaque: false },
  { file: "public/icon-512.png", size: 512, badge: 0.74, opaque: true },
  { file: "public/apple-touch-icon.png", size: 180, badge: 0.74, opaque: true },
];
const licensePath = "assets/images/ICON-LICENSE.txt";

function sources() {
  const { KurdLoveBrand: brand } = loadSource(`${app}/constants/brand.ts`);
  const iconPath = path.join(root, app, "node_modules/lucide-react-native/dist/cjs/icons/sun.js");
  const sun = evaluate(fs.readFileSync(iconPath, "utf8"), iconPath, {
    imports: { "../createLucideIcon.js": (name, nodes) => ({ name, nodes }) },
  });
  if (sun.name !== "Sun") throw new Error("Expected the existing Lucide Sun mark");
  const license = fs.readFileSync(path.join(root, app, "node_modules/lucide-react-native/LICENSE"), "utf8");
  return { brand, nodes: sun.nodes, license };
}

function escapeAttribute(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

async function renderAsset(asset, source = sources()) {
  const { size, badge, opaque } = asset;
  const { brand, nodes } = source;
  const diameter = size * badge;
  // Keep AppBrandBadge's existing 15:28 Sun-to-badge proportions and 2.4 stroke.
  const glyph = diameter * 15 / 28;
  const offset = (size - glyph) / 2;
  const shapes = nodes.map(([tag, attributes]) => {
    if (!["circle", "path"].includes(tag)) throw new Error(`Unexpected Sun shape: ${tag}`);
    const props = Object.entries(attributes).filter(([key]) => key !== "key")
      .map(([key, value]) => `${key}="${escapeAttribute(value)}"`).join(" ");
    return `<${tag} ${props}/>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    ${opaque ? `<rect width="${size}" height="${size}" fill="${brand.surface}"/>` : ""}
    <circle cx="${size / 2}" cy="${size / 2}" r="${diameter / 2}" fill="${brand.sunSoft}"/>
    <g transform="translate(${offset} ${offset}) scale(${glyph / 24})" fill="none" stroke="${brand.redDeep}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${shapes}</g>
  </svg>`;
  let image = sharp(Buffer.from(svg));
  if (opaque) image = image.removeAlpha();
  return image.png({ compressionLevel: 9 }).toBuffer();
}

async function validateAsset(asset, buffer, source = sources()) {
  const failures = [];
  const actual = sharp(buffer);
  const metadata = await actual.metadata();
  if (metadata.format !== "png" || metadata.width !== asset.size || metadata.height !== asset.size) {
    failures.push(`${asset.file} must be a ${asset.size}x${asset.size} PNG`);
  }
  if (asset.opaque && metadata.hasAlpha) failures.push(`${asset.file} must not have an alpha channel`);
  const pixels = await actual.ensureAlpha().raw().toBuffer();
  const expected = await sharp(await renderAsset(asset, source)).ensureAlpha().raw().toBuffer();
  if (!pixels.equals(expected)) failures.push(`${asset.file} does not match the existing KurdLove Sun mark`);
  return failures;
}

async function checkBrandAssets() {
  const failures = [];
  const source = sources();
  for (const asset of assets) {
    try {
      failures.push(...await validateAsset(asset, fs.readFileSync(path.join(root, app, asset.file)), source));
    } catch (error) {
      failures.push(`${asset.file}: ${error.message}`);
    }
  }
  try {
    const notice = fs.readFileSync(path.join(root, app, licensePath), "utf8");
    if (!notice.includes(source.license.replace(/\r\n/g, "\n"))) failures.push("Icon license notice is incomplete");
  } catch {
    failures.push("Missing icon license notice");
  }
  const expo = JSON.parse(fs.readFileSync(path.join(root, app, "app.json"), "utf8")).expo;
  const splash = expo.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === "expo-splash-screen")?.[1];
  const configured = [expo.icon, expo.android?.adaptiveIcon?.foregroundImage, splash?.image, expo.web?.favicon];
  if (configured.some((file, index) => file?.replace(/^\.\//, "") !== assets[index].file)) {
    failures.push("Expo must reference the checked KurdLove brand assets");
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(root, app, "public/manifest.webmanifest"), "utf8"));
  if (!manifest.icons?.some(icon => icon.src === "/icon-512.png" && icon.sizes === "512x512" && icon.type === "image/png")) {
    failures.push("Web manifest must reference the checked 512x512 icon");
  }
  return failures;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && !["--write", "--check"].includes(args[0]))) {
    throw new Error("Usage: node scripts/native-brand-assets.cjs [--check|--write]");
  }
  if (args[0] === "--write") {
    const source = sources();
    for (const asset of assets) fs.writeFileSync(path.join(root, app, asset.file), await renderAsset(asset, source));
    fs.writeFileSync(path.join(root, app, licensePath),
      "KurdLove app icons reuse the Lucide Sun mark from AppBrandBadge.\n" +
      "Generated by scripts/native-brand-assets.cjs; existing KurdLove brand colors.\n\n" +
      source.license.replace(/\r\n/g, "\n"));
  }
  const failures = await checkBrandAssets();
  if (failures.length) throw new Error(failures.join("\n"));
  console.log("KurdLove brand assets passed: six platform-sized PNGs and the icon license notice.");
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { assets, app, licensePath, renderAsset, validateAsset, checkBrandAssets };
