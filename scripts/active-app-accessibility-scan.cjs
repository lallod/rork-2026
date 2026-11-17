const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const appRoot = path.join(root, 'rork-2026-main', 'expo');
const distRoot = path.join(appRoot, 'dist');
const routeSmokeSource = fs.readFileSync(path.join(appRoot, 'scripts', 'web-route-smoke.cjs'), 'utf8');
const routeMatch = /const routes = (\[[\s\S]*?\]);\r?\n\r?\nconst signedOutRoutes/u.exec(routeSmokeSource);
if (!routeMatch) throw new Error('Could not read the active route inventory');
const routes = Function(`"use strict"; return ${routeMatch[1]};`)();
const port = Number(process.env.ACCESSIBILITY_SCAN_PORT || 8105);
const language = process.env.ACCESSIBILITY_SCAN_LANGUAGE || 'en';
const theme = process.env.ACCESSIBILITY_SCAN_THEME || 'kurdlove';
if (!['en', 'ckb'].includes(language) || !['kurdlove', 'midnight'].includes(theme)) throw new Error('Unsupported accessibility test appearance');
const baseUrl = `http://127.0.0.1:${port}`;
const contentTypes = { '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2' };

if (!fs.existsSync(path.join(distRoot, 'index.html'))) throw new Error('Active app web dist is missing; run the web smoke/build first');
const { chromium } = require(require.resolve('playwright', { paths: [appRoot] }));

function startServer() {
  const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url || '/', baseUrl).pathname);
    const safePath = path.normalize(pathname).replace(/^(\.\.(\\|\/|$))+/u, '');
    let filePath = path.join(distRoot, safePath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) filePath = path.join(distRoot, 'index.html');
    response.writeHead(200, { 'content-type': contentTypes[path.extname(filePath)] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

async function main() {
  const axeResponse = await fetch('https://cdn.jsdelivr.net/npm/axe-core@4.10.3/axe.min.js');
  if (!axeResponse.ok) throw new Error(`Could not load axe-core (${axeResponse.status})`);
  const axeSource = await axeResponse.text();
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(({ language, theme }) => {
    window.localStorage.setItem('kurdlove_access_state', JSON.stringify({ role: 'member', dataSourceMode: 'local' }));
    window.localStorage.removeItem('kurdlove.authToken');
    window.localStorage.setItem('app_language', language);
    window.localStorage.setItem('app_theme', theme);
  }, { language, theme });
  const page = await context.newPage();
  const results = [];
  try {
    for (const route of routes) {
      await page.goto(new URL(route, baseUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForTimeout(350);
      const renderedUrl = new URL(page.url());
      if (!['/welcome', '/auth'].includes(new URL(route, baseUrl).pathname) && renderedUrl.pathname === '/welcome') {
        throw new Error('Accessibility scan was redirected to /welcome; rebuild with E2E auth and local access enabled');
      }
      await page.addScriptTag({ content: axeSource });
      const scan = await page.evaluate(async () => window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      }));
      const violations = scan.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        nodes: violation.nodes.length,
        help: violation.help,
        examples: violation.nodes.slice(0, 3).map((node) => ({
          target: node.target,
          html: node.html.slice(0, 500),
          failureSummary: node.failureSummary,
        })),
      }));
      results.push({ route, violations });
    }
  } finally {
    await context.close();
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }

  const affectedRoutes = results.filter((result) => result.violations.length);
  const seriousOrCritical = results.flatMap((result) => result.violations.map((violation) => ({ route: result.route, ...violation })))
    .filter((violation) => ['serious', 'critical'].includes(violation.impact));
  const ruleTotals = {};
  for (const result of results) {
    for (const violation of result.violations) ruleTotals[violation.id] = (ruleTotals[violation.id] || 0) + violation.nodes;
  }
  console.log(JSON.stringify({
    ok: seriousOrCritical.length === 0,
    language,
    theme,
    scope: 'Local browser rendering and automated accessibility rules, not live backend or physical device verification.',
    routeCount: routes.length,
    affectedRouteCount: affectedRoutes.length,
    ruleTotals,
    seriousOrCritical,
    results: affectedRoutes,
  }));
  if (seriousOrCritical.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
