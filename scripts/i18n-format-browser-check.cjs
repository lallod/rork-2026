const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const ts = require('typescript');
const { chromium, webkit } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { runFormattingCases } = require('./lib/i18n-format-cases.cjs');
const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const output = path.join(root, 'tmp/sorani-formatting-2026-09-27');
const origin = 'https://formatting.fixture.invalid';
const appRequire = createRequire(path.join(app, 'package.json'));
const files = new Map();
const imports = {};

for (const name of ['intl-datetimeformat', 'intl-numberformat', 'bigdecimal', 'intl-localematcher', 'fast-memoize']) {
  const id = `@formatjs/${name}`;
  const url = `/packages/${name}.js`;
  imports[id] = url;
  const resolved = name === 'fast-memoize'
    ? createRequire(appRequire.resolve('@formatjs/intl-localematcher')).resolve(id) : appRequire.resolve(id);
  files.set(url, fs.readFileSync(resolved, 'utf8'));
}
for (const name of ['index', 'formatters', 'soraniLegacy.generated', 'soraniManual', 'soraniDynamic']) {
  const url = `/source/${name}.js`;
  imports[`@/lib/i18n/${name}`] = url;
  files.set(url, ts.transpileModule(fs.readFileSync(path.join(app, `lib/i18n/${name}.ts`), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText);
  files.set(`/source/${name}`, files.get(url));
}
for (const name of ['ckb-date', 'ckb-number', 'time-zones']) {
  files.set(`/source/format-data/${name}.json`, `export default ${fs.readFileSync(path.join(app, `lib/i18n/format-data/${name}.json`), 'utf8')};`);
}

async function main() {
  fs.mkdirSync(output, { recursive: true });
  const results = [];
  for (const test of [
    { engine: 'chromium', zone: 'Europe/Oslo', locale: 'nb-NO', width: 360 },
    { engine: 'webkit', zone: 'Europe/Oslo', locale: 'nb-NO', width: 390 },
    { engine: 'webkit', zone: 'America/New_York', locale: 'en-US', width: 390, forceFallback: true },
    { engine: 'chromium', zone: 'Asia/Baghdad', locale: 'en-US', width: 360 },
    { engine: 'chromium', zone: 'Asia/Kathmandu', locale: 'nb-NO', width: 320 },
    { engine: 'webkit', zone: 'Pacific/Chatham', locale: 'en-US', width: 430 },
  ]) {
    const browser = await (test.engine === 'webkit' ? webkit : chromium).launch();
    const context = await browser.newContext({ locale: test.locale, timezoneId: test.engine === 'webkit' ? test.zone : undefined, viewport: { width: test.width, height: 844 }, isMobile: true, hasTouch: true });
    const errors = [];
    try {
      const page = await context.newPage();
      const session = test.engine === 'chromium' ? await context.newCDPSession(page) : null;
      if (session) await session.send('Emulation.setTimezoneOverride', { timezoneId: test.zone });
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) { errors.push(`Unexpected remote request: ${url.origin}`); return route.abort(); }
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><head><script type="importmap">${JSON.stringify({ imports })}</script></head><body>Isolated formatter verification</body></html>` });
        if (!files.has(url.pathname)) { errors.push(`Unexpected module ${url.pathname}`); return route.abort(); }
        return route.fulfill({ contentType: 'text/javascript', body: files.get(url.pathname) });
      });
      await page.goto(origin);
      await page.evaluate(force => {
        window.nativeFormatters = { DateTimeFormat: Intl.DateTimeFormat, NumberFormat: Intl.NumberFormat, dateMethod: Date.prototype.toLocaleString };
        window.localeSupport = { date: Intl.DateTimeFormat.supportedLocalesOf(['ckb-IQ']), number: Intl.NumberFormat.supportedLocalesOf(['ckb-IQ']) };
        if (force) {
          for (const key of ['DateTimeFormat', 'NumberFormat']) {
            const Original = Intl[key];
            function Forced(...args) { return new Original(...args); }
            Forced.supportedLocalesOf = () => [];
            Intl[key] = Forced;
          }
        }
        window.initialConstructors = { date: Intl.DateTimeFormat, number: Intl.NumberFormat };
      }, test.forceFallback);
      await page.addScriptTag({ type: 'module', content: 'import * as i18n from "/source/index.js"; import * as formatters from "/source/formatters.js"; window.appFormatting = { i18n, formatters };' });
      await page.waitForFunction(() => !!window.appFormatting);
      const result = await page.evaluate(`(${runFormattingCases.toString()})(window.appFormatting, window.nativeFormatters)`);
      const integrity = await page.evaluate(() => ({ date: Intl.DateTimeFormat === window.initialConstructors.date,
        number: Intl.NumberFormat === window.initialConstructors.number, method: Date.prototype.toLocaleString === window.nativeFormatters.dateMethod,
        support: window.localeSupport }));
      assert.ok(integrity.date && integrity.number && integrity.method, 'App formatting must not replace global Intl/Date');
      let changedZone;
      if (session) {
        await session.send('Emulation.setTimezoneOverride', { timezoneId: 'America/Los_Angeles' });
        changedZone = await page.evaluate(() => {
          const options = { year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit' };
          const actual = window.appFormatting.i18n.formatAppDate('2026-09-27T02:00:00Z', options, 'ckb');
          const expected = window.appFormatting.i18n.formatAppDate('2026-09-27T02:00:00Z', { ...options, timeZone: 'America/Los_Angeles' }, 'ckb');
          return { actual, expected, zone: new Intl.DateTimeFormat().resolvedOptions().timeZone };
        });
        assert.equal(changedZone.actual, changedZone.expected, 'Device zone change while open');
        assert.equal(changedZone.zone, 'America/Los_Angeles');
        await session.detach();
      }
      assert.deepEqual(errors, []);
      results.push({ ...test, ...result, integrity, changedZone, errors });
      console.log(`${test.engine} ${test.zone}${test.forceFallback ? ' forced fallback' : ''}: ${result.checks} checks passed`);
    } finally { await context.close(); await browser.close(); }
  }
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
  console.log(`6 browser contexts passed. Evidence: ${path.relative(root, output)}`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
