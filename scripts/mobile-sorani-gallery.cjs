const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("../rork-2026-main/expo/node_modules/@playwright/test");
const out = path.resolve(__dirname, "../tmp/mobile-sorani-review");
const report = JSON.parse(fs.readFileSync(path.join(out, "after-ckb-360.json"), "utf8"));
const escape = value => value.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const cards = report.results.map(page => `<article><h2>${escape(page.route)}</h2><a href="after/ckb-360/${page.id}.png"><img src="after/ckb-360/${page.id}.png" alt="${escape(page.route)}"></a>${Array.from({ length: Math.max(0, page.panels - 1) }, (_, i) => `<a href="after/ckb-360/${page.id}-scroll-${i + 1}.png">Part ${i + 2}</a>`).join(" ")}</article>`);
const style = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;background:#edf2ee;color:#1c2721;font:14px system-ui;padding:16px}main{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}h1{font-size:22px}h2{height:34px;font:12px/17px system-ui;overflow-wrap:anywhere}img{width:100%;display:block;border:1px solid #c8d5cc}a{color:#1e6443}article{min-width:0}.compare{display:flex;flex-wrap:wrap;gap:20px}.compare figure{margin:0;width:320px;max-width:100%}figcaption{margin:8px 0}@media(max-width:700px){main{grid-template-columns:repeat(2,minmax(0,1fr))}}</style>`;
const comparison = [
  ["Swipe before", "swipe-small-before.png"],
  ["Swipe after", "after/ckb-320/46-swipe.png"],
  ["Event before", "event-small-before.png"],
  ["Event after", "after/ckb-320/64-event-detail-eventId-e1.png"],
].map(([title, file]) => `<figure><figcaption>${title}</figcaption><a href="${file}"><img src="${file}" alt="${title}"></a></figure>`).join("");
fs.writeFileSync(path.join(out, "index.html"), `${style}<h1>Sorani mobile layout review</h1><p>${report.results.length} local browser route/state captures at 360 x ${report.height}. These are not screenshots from native iOS or Android. <a href="font-comparison.html">Font comparison</a></p><h2>Small-screen corrections: 320 x 568</h2><section class="compare">${comparison}</section><h2>All captured routes and states</h2><main>${cards.join("")}</main>`);
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 1210 } });
    for (let offset = 0; offset < cards.length; offset += 8) {
      const file = path.join(out, `contact-${Math.floor(offset / 8) + 1}.html`);
      fs.writeFileSync(file, `${style}<main>${cards.slice(offset, offset + 8).join("")}</main>`);
      await page.goto(pathToFileURL(file).href);
      await page.screenshot({ path: file.replace(/\.html$/, ".png"), fullPage: true });
    }
    console.log(`Created gallery and ${Math.ceil(cards.length / 8)} contact sheets.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
