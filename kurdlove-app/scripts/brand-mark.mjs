// Draws the KurdLove sun-heart symbol and renders icon, splash and favicon files.
import { chromium } from "/usr/local/lib/node_modules/playwright/index.mjs";
import { writeFileSync } from "node:fs";

// Nine uneven, rounded hand-drawn rays (deliberately unlike the 21 pointed rays of the flag sun).
const RAYS = [[0, 27, 41], [39, 28, 39], [81, 27, 42], [121, 28, 38], [159, 27, 40], [202, 28, 42], [241, 27, 38], [279, 28, 41], [320, 27, 39]];
const ray = ([deg, a, b], i) => {
  const t = (deg * Math.PI) / 180, p = (r, o = 0) => [50 + r * Math.sin(t) + o * Math.cos(t), 50 - r * Math.cos(t) + o * Math.sin(t)].map(n => +n.toFixed(1)).join(" ");
  return `M${p(a)} Q${p((a + b) / 2, i % 2 ? 1.6 : -1.6)} ${p(b)}`;
};
export const RAY_PATH = RAYS.map(ray).join(" ");
export const HEART_PATH = "M50 63 C43 58 35 52 35.5 44.5 C36 37 45.5 35.5 50 42.5 C54 35.5 64 36.5 64.5 44 C65 52 57 58.5 50 63 Z";
export const mark = (sun, heart) => `<path d="${RAY_PATH}" fill="none" stroke="${sun}" stroke-width="6.2" stroke-linecap="round"/><path d="${HEART_PATH}" fill="${heart}"/>`;
export const svg = ({ bg, sun, heart, scale = 1, radius = 0 }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">${bg ? `<rect width="100" height="100" rx="${radius}" fill="${bg}"/>` : ""}<g transform="translate(50 50) scale(${scale}) translate(-50 -50)">${mark(sun, heart)}</g></svg>`;

const GREEN = "#205C40", SAFFRON = "#F2C84B", CREAM = "#F5F7F4", RED = "#A93132";
const browser = await chromium.launch();
const page = await browser.newPage();
async function png(file, size, markup, transparent = false) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0">${markup}</body>`);
  await page.screenshot({ path: file, omitBackground: transparent });
}
const icon = svg({ bg: GREEN, sun: SAFFRON, heart: CREAM, scale: 0.92 });
await png("assets/images/icon.png", 1024, icon);
await png("assets/images/adaptive-icon.png", 1024, svg({ sun: SAFFRON, heart: CREAM, scale: 0.68 }), true);
await png("assets/images/splash-icon.png", 1024, svg({ bg: GREEN, sun: SAFFRON, heart: CREAM, scale: 0.82, radius: 24 }), true);
await png("assets/images/favicon.png", 48, svg({ bg: GREEN, sun: SAFFRON, heart: CREAM, radius: 22 }), true);
writeFileSync("docs/brand/logo-mark.svg", svg({ sun: SAFFRON, heart: RED }));
writeFileSync("docs/brand/logo-mark-mono.svg", svg({ sun: GREEN, heart: GREEN }));
writeFileSync("docs/brand/app-icon.svg", icon);
await browser.close();
console.log(JSON.stringify({ RAY_PATH, HEART_PATH }));
