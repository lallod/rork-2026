const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("../rork-2026-main/expo/node_modules/@playwright/test");
const out = path.resolve(__dirname, "../tmp/remaining-work-audit");
const escape = value => String(value).replace(/[&<>\"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const reports = fs.readdirSync(out).filter(file => /^after-.*\.json$/.test(file)).map(file => ({
  ...JSON.parse(fs.readFileSync(path.join(out, file), "utf8")), variant: file.slice(6, -5),
}));
const style = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;padding:20px;background:#f5f6f8;color:#21252d;font:14px/1.5 system-ui}h1{font-size:24px}h2{font-size:17px}h3{font-size:12px;overflow-wrap:anywhere;margin:4px 0;height:36px}a{color:#195dc0}img{width:100%;height:auto;display:block;border:1px solid #d5d8df}main{max-width:1000px;margin:auto}.pair{display:grid;grid-template-columns:1fr 1fr;gap:20px;border-top:1px solid #d5d8df;padding:16px 0}.pair figure{margin:0;max-width:412px}figcaption{margin-bottom:8px}.contact{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.contact article{min-width:0}.contact p{font-size:10px;margin:4px 0}summary{cursor:pointer;font-weight:600;padding:12px 0}nav{display:flex;flex-wrap:wrap;gap:6px 12px}small{display:block;color:#4f5967}@media(max-width:600px){body{padding:12px}.pair{gap:10px}.contact{grid-template-columns:repeat(2,minmax(0,1fr))}}</style>`;
const image = (report, item) => `after/${report.variant}/${item.id}.png`;
const routeKeys = [...new Set(reports.flatMap(report => report.results.map(item => item.route)))];
const nav = routeKeys.map((route, i) => `<a href="#route-${i}">${escape(route)}</a>`).join("");
const crossDir = path.join(out, "cross-check");
const crossLinks = fs.existsSync(crossDir) ? fs.readdirSync(crossDir).filter(file => /^after-.*\.json$/.test(file)).map(file => {
  const report = JSON.parse(fs.readFileSync(path.join(crossDir, file), "utf8"));
  const variant = file.slice(6, -5);
  return `<h2>${escape(report.deviceName)} / ${escape(report.language)} / ${report.width} x ${report.height} / ${escape(report.theme)}</h2><nav>${report.results.map(item => `<a href="cross-check/after/${variant}/${item.id}.png">${escape(item.route)}</a>`).join("")}</nav>`;
}).join("") : "";
const sections = routeKeys.map((route, i) => `<details id="route-${i}"${i === 0 ? " open" : ""}><summary>${escape(route)}</summary><section class="pair">${reports.map(report => {
  const item = report.results.find(row => row.route === route);
  if (!item) return "";
  const src = image(report, item);
  return `<figure><figcaption>${escape(report.deviceName)} / ${escape(report.engine)} / ${escape(report.language)} / ${report.width} x ${report.height}<small>${item.error ? escape(item.error) : "Browser fixture, not a native device"}</small></figcaption><a href="${src}"><img loading="lazy" src="${src}" alt="${escape(route)}"></a><p>${Array.from({length: Math.max(0, (item.panels || 0) - 1)}, (_, n) => `<a href="after/${report.variant}/${item.id}-scroll-${n + 1}.png">Scroll ${n + 1}</a>`).join(" | ")}</p></figure>`;
}).join("")}</section></details>`).join("");
fs.writeFileSync(path.join(out, "index.html"), `${style}<main><h1>KurdLove: remaining-work mobile audit</h1><p>12 September 2026. ${reports.reduce((sum, r) => sum + r.results.length, 0)} primary route/state captures using isolated local fixtures, plus selected cross-checks below. External application APIs were blocked. Images and data are test fixtures. This is not an authenticated production audit, an iOS/Android native test, or a before/after redesign.</p><details><summary>All captured routes</summary><nav>${nav}</nav></details><details><summary>Short-screen, dark and cross-language checks</summary>${crossLinks}</details>${sections}</main>`);
const summary = reports.map(report => ({
  device: report.deviceName, engine: report.engine, language: report.language,
  width: report.width, height: report.height, nativeDeviceTest: false,
  routes: report.results.length,
  errors: report.results.filter(item => item.error).map(item => ({ route: item.route, error: item.error })),
  horizontalOverflow: report.results.filter(item => item.overflow).map(item => item.route),
  pageErrors: report.results.filter(item => item.pageErrors?.length).map(item => ({ route: item.route, errors: item.pageErrors })),
  failedVisibleImages: report.results.flatMap(item => (item.images || []).filter(img => !img.loaded).map(img => ({ route: item.route, alt: img.alt }))),
  pngCount: fs.readdirSync(path.join(out, "after", report.variant)).filter(file => file.endsWith(".png")).length,
}));
fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 2));
const rows = routeKeys.map(route => `| \`${route}\` | ${reports.map(report => {
  const item = report.results.find(row => row.route === route);
  return item ? `[${item.error ? "Error" : "Image"}](../../tmp/remaining-work-audit/${image(report, item)})${item.pageErrors?.length ? " (console findings)" : ""}` : "Not captured";
}).join(" | ")} |`);
fs.writeFileSync(path.resolve(__dirname, "../docs/kurdlove-mobile-audit-route-index-2026-09-12.md"), `# Mobile audit route index\n\nGenerated by \`scripts/remaining-work-audit-gallery.cjs\`. These are current-state local browser screenshots, not native or live-backend acceptance. Scroll captures are linked in the [gallery](../tmp/remaining-work-audit/index.html). Screenshots live in ignored \`tmp\`; regenerate locally after a fixture build.\n\n| Route/state | ${reports.map(report => `${report.deviceName} ${report.language}`).join(" | ")} |\n| --- | ${reports.map(() => "---").join(" | ")} |\n${rows.join("\n").replaceAll("../../tmp/", "../tmp/")}\n`);
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport: {width: 1000, height: 1400}});
    for (const report of reports) {
      for (let offset = 0; offset < report.results.length; offset += 8) {
        const file = path.join(out, `contact-${report.variant}-${Math.floor(offset / 8) + 1}.html`);
        const cards = report.results.slice(offset, offset + 8).map(item => `<article><h3>${escape(item.route)}</h3><img src="${image(report, item)}" alt="${escape(item.route)}"><p>${report.deviceName} / ${report.language}</p></article>`).join("");
        fs.writeFileSync(file, `${style}<section class="contact">${cards}</section>`);
        await page.goto(pathToFileURL(file).href);
        await page.screenshot({path: file.replace(/\.html$/, ".png"), fullPage: true});
      }
    }
    console.log(JSON.stringify(summary, null, 2));
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
