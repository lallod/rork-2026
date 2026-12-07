const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("../rork-2026-main/expo/node_modules/@playwright/test");
const root = path.resolve(__dirname, "..");
const out = path.join(root, "tmp/mobile-sorani-review");
const fonts = path.join(root, "rork-2026-main/expo/assets/fonts");
fs.mkdirSync(out, { recursive: true });
const samples = ["\u0626\u06ce\u0645\u06d5", "\u0626\u06d5\u0645", "\u0626\u0627\u0632\u0627\u062f\u06cc", "\u0628\u0626\u0628", "\u0628\u0626", "\u0626"];
const faces = [["old", "Rudaw-Bold.ttf", "Before: old bold"], ["new", "NotoSansArabic-Bold.ttf", "After: corrected bold"], ["regular", "Rudaw-Regular.ttf", "Standard: Rudaw Regular"]];
const css = faces.map(([family, file]) => `@font-face{font-family:${family};src:url(data:font/ttf;base64,${fs.readFileSync(path.join(fonts, file)).toString("base64")})}`).join("\n");
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sorani font check</title><style>${css}
*{box-sizing:border-box}body{margin:0;padding:24px;font:15px system-ui;background:#f5f7f6;color:#18271f}h1{font-size:22px}section{padding:20px 0;border-top:1px solid #cdd5d0}h2{font:600 14px system-ui;margin:0 0 12px}p{margin:0;font-size:40px;line-height:1.8;letter-spacing:0;word-break:normal;overflow-wrap:normal}.words{display:flex;flex-wrap:wrap;gap:12px 28px}.note{font:14px/1.5 system-ui;max-width:680px;color:#56635a}</style>
<h1>Sorani: contextual letter forms</h1><p class="note">Same Unicode text, with Kurdish language metadata (ckb). The last three samples test medial, final and isolated forms, not vocabulary.</p>
${faces.map(([family, , label]) => `<section><h2>${label}</h2><div class="words" lang="ckb" dir="rtl" style="font-family:${family}">${samples.map((word, i) => `<p id="${family}-${i}">${word}</p>`).join("")}</div></section>`).join("")}</html>`;
fs.writeFileSync(path.join(out, "font-comparison.html"), html);
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 850, height: 880 } });
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
    const { root: document } = await cdp.send("DOM.getDocument");
    const evidence = [];
    for (const [family] of faces) {
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: document.nodeId, selector: `#${family}-0` });
      const { fonts: actual } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
      assert.ok(actual.some(font => font.isCustomFont && (family === "new" ? /Noto Sans Arabic/i : /Rudaw/i).test(font.familyName)), family);
      evidence.push({ family, actual });
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: path.join(out, "font-comparison.png"), fullPage: true });
    fs.writeFileSync(path.join(out, "font-rendering.json"), JSON.stringify(evidence, null, 2));
    console.log("PASS: all three real font faces rendered; comparison saved in tmp/mobile-sorani-review.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
