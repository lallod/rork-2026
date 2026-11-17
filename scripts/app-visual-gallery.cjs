const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const root = path.resolve(__dirname, "..");
const output = path.resolve(root, process.env.UI_AUDIT_OUTPUT || "tmp/ui-review-2026-09-12");
const phase = process.argv[2] || "before";
const language = process.env.UI_AUDIT_LANGUAGE || "en";
const width = Number(process.env.UI_AUDIT_WIDTH || 390);
const theme = process.env.UI_AUDIT_THEME || "light";
const deviceName = process.env.UI_AUDIT_DEVICE || "";
const textScale = Number(process.env.UI_AUDIT_TEXT_SCALE || 1);
const variant = `${language}-${width}${theme === "dark" ? "-dark" : ""}${deviceName ? "-" + deviceName.toLowerCase().replace(/\s+/g, "-") : ""}${textScale !== 1 ? `-text-${textScale}` : ""}`;
const { chromium } = require(require.resolve("@playwright/test", { paths: [path.join(root, "rork-2026-main/expo")] }));
const escape = value => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
if (phase === "serve") {
  const types = { ".html": "text/html; charset=utf-8", ".png": "image/png", ".json": "application/json" };
  require("node:http").createServer((request, response) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const target = path.resolve(output, "." + decodeURIComponent(pathname === "/" ? "/index.html" : pathname));
    if (!target.startsWith(output + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      response.writeHead(404); response.end("Not found"); return;
    }
    response.writeHead(200, { "Content-Type": types[path.extname(target)] || "application/octet-stream" });
    fs.createReadStream(target).pipe(response);
  }).listen(Number(process.argv[3] || 8201), "127.0.0.1");
  return;
}
const report = JSON.parse(fs.readFileSync(path.join(output, `${phase}-${variant}.json`), "utf8"));
const notesFile = path.join(root, "docs/ui-polish-notes-2026-09-12.json");
const notes = !process.env.UI_AUDIT_OUTPUT && fs.existsSync(notesFile) ? JSON.parse(fs.readFileSync(notesFile, "utf8")) : {};
const file = (phase, id) => `${phase}/${variant}/${id}.png`;
const cards = report.results.map(item => {
  const note = notes[item.route] || notes[item.path] || (item.route !== item.path ? `Ekstra tilstand eller alias: ${item.path}.` : "Skjermbilde tatt. Se revisjonsloggen for funn og verifisert status.");
  const frames = ["before", "after"].filter(phase => fs.existsSync(path.join(output, file(phase, item.id)))).map(phase => `<figure><figcaption>${phase === "before" ? "Før" : "Etter"}</figcaption><a href="${file(phase, item.id)}" target="_blank"><img loading="lazy" src="${file(phase, item.id)}" alt="${phase} ${escape(item.route)}"></a></figure>`).join("");
  const scrolls = ["before", "after"].flatMap(phase => Array.from({ length: 7 }, (_, i) => {
    const id = item.id + "-scroll-" + (i + 1);
    return fs.existsSync(path.join(output, file(phase, id))) ? `<a href="${file(phase, id)}" target="_blank">${phase === "before" ? "Før" : "Etter"} ${i + 2}</a>` : "";
  })).join(" ");
  return `<article data-route="${escape(item.route)}"><h2>${escape(item.route)}</h2><p>${escape(note)}</p>${item.error ? `<p class="error">${escape(item.error)}</p>` : ""}<div class="frames">${frames}</div>${scrolls ? `<details><summary>Resten av siden</summary><nav>${scrolls}</nav></details>` : ""}</article>`;
}).join("");
fs.writeFileSync(path.join(output, "index.html"), `<!doctype html><html lang="nb"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KurdLove UI - før og etter</title><style>*{box-sizing:border-box}body{margin:0;background:#f4f6f7;color:#192820;font:15px/1.5 system-ui;letter-spacing:0}header{padding:28px max(20px,calc((100% - 1180px)/2));background:white;border-bottom:1px solid #d9e1df;position:sticky;top:0;z-index:1}h1{font-size:25px;margin:0 0 4px}header p{margin:0;color:#54635c}input{margin-top:14px;border:1px solid #b9c7c0;padding:10px 12px;border-radius:6px;width:min(100%,480px);font:inherit}main{max-width:1180px;margin:auto;padding:24px 16px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}article{background:white;border:1px solid #dfe5e2;border-radius:8px;padding:16px;min-width:0}h2{font-size:15px;overflow-wrap:anywhere;margin:0}p{font-size:13px;color:#526259}.frames{display:flex;gap:12px}figure{flex:1;margin:0;min-width:0}figcaption{font-weight:650;font-size:12px;margin:8px 0}img{width:100%;height:auto;display:block;border:1px solid #e0e6e3}a{color:#1e6045}summary{padding-top:12px;cursor:pointer;font-size:13px}nav{display:flex;gap:12px;flex-wrap:wrap}.error{color:#ac2731}@media(max-width:700px){main{grid-template-columns:1fr}header{position:static}}@media(prefers-reduced-motion:no-preference){article{transition:box-shadow .15s}article:hover{box-shadow:0 4px 16px #183a2110}}</style><header><h1>KurdLove: små justeringer, tydeligere sider</h1><p>${report.results.length} ruter · ${language === "ckb" ? "Sorani RTL" : "Engelsk"} · ${width}px · Isolerte testdata, ingen ekte kontoer endret.</p><input id="search" aria-label="Filtrer sider" placeholder="Finn en side, f.eks. settings eller profile"></header><main>${cards}</main><script>document.getElementById('search').addEventListener('input',event=>{const query=event.target.value.toLowerCase();document.querySelectorAll('article').forEach(item=>item.hidden=!item.textContent.toLowerCase().includes(query))})</script></html>`);

fs.copyFileSync(path.join(output, "index.html"), path.join(output, `index-${variant}.html`));
const editions = fs.readdirSync(output).filter(name => /^index-(en|ckb)-\d+.*\.html$/.test(name));
fs.writeFileSync(path.join(output, "index.html"), `<!doctype html><html lang="nb"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KurdLove UI-gjennomgang</title><style>body{max-width:920px;margin:48px auto;padding:0 24px;font:16px/1.6 system-ui;color:#192820;background:#f4f6f7;letter-spacing:0}h1{font-size:28px}a{color:#1e6045}li{margin:14px 0}p{max-width:720px}small{color:#526259}</style><h1>KurdLove: mobilgjennomgang</h1><p>Skjermbilder fra isolerte testdata. Variantene viser språk, bredde, tema og nettleserens enhetsprofil.</p><ul>${editions.map(name => `<li><a href="${name}">${escape(name.replace(/^index-/, "").replace(/\.html$/, ""))}</a></li>`).join("")}</ul><p>Etterbilder vises der de er tatt. Åpne «Resten av siden» for bilder lenger ned. Se revisjonsloggen for verifiserte funn og status.</p><small>Dette er nettlesertester, ikke fysisk mobilakseptanse. Større tekst er en separat nettleser-stresstest, ikke iOS Dynamic Type eller Androids systeminnstillinger. Ekte betaling, systemdialoger og eksterne innloggingsvinduer er ikke dokumentert som ferdigtestet. Ingenting er publisert.</small></html>`);

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1410 } });
    for (let offset = 0; offset < report.results.length; offset += 8) {
      const items = report.results.slice(offset, offset + 8);
      const html = `<!doctype html><html><meta charset="utf-8"><style>body{margin:0;padding:10px;font:13px system-ui;background:#e5e9e7}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}figure{margin:0;background:white}figcaption{height:40px;padding:5px;overflow-wrap:anywhere}img{display:block;width:100%}</style><div class="grid">${items.map(item => `<figure><figcaption>${escape(item.id)}</figcaption><img src="${pathToFileURL(path.join(output, file(phase, item.id))).href}"></figure>`).join("")}</div>`;
      const name = `${phase}-${variant}-contact-${offset / 8 + 1}`;
      fs.writeFileSync(path.join(output, name + ".html"), html);
      await page.goto(pathToFileURL(path.join(output, name + ".html")).href);
      await page.screenshot({ path: path.join(output, name + ".png"), fullPage: true });
    }
  } finally { await browser.close(); }
  console.log(`Gallery and ${Math.ceil(report.results.length / 8)} contact sheets: ${output}`);
})().catch(error => { console.error(error); process.exitCode = 1; });
