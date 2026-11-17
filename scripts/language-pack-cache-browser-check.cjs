const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const esbuild = require('esbuild');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const { outputPath } = require('./admin-language-draft-package.cjs');
const { sha } = require('./admin-language-workflow-fixture.cjs');
async function main() {
  const out = outputPath(process.argv.slice(2)), checks = [], external = [], errors = [];
  const build = { scope: sha('browser-scope'), sourceHash: sha('browser-source'), appVersion: '1.2.3', locale: 'ckb-IQ',
    direction: 'rtl', fallbackLocale: 'en-US', fontId: 'RudawRegular', publicOrigin: 'https://fixture.invalid', sources: ['Continue'] };
  const packs = Array.from({ length: 24 }, (_, i) => {
    const raw = JSON.stringify({ format: 'kurdlove.language-pack.v1', sourceHash: build.sourceHash, appVersion: build.appVersion,
      templateVersion: 'kurdlove.named-interpolation.v1', locale: build.locale, direction: build.direction,
      fallbackLocale: build.fallbackLocale, fontId: build.fontId, version: i + 1, messages: [{ source: 'Continue', value: 'Fixture ' + i }] });
    return { raw, pin: { sha256: sha(raw), bytes: Buffer.byteLength(raw), version: i + 1 } };
  });
  const built = esbuild.buildSync({ stdin: { resolveDir: path.resolve('rork-2026-main/expo'), contents: `
    import storage from '@react-native-async-storage/async-storage';
    import { createPlatformLanguagePackCache, isLanguagePackCacheKey } from './lib/i18n/languagePackCache';
    import { languagePackCacheKey } from './lib/i18n/pack-contract.generated/languagePackContract';
    const build = ${JSON.stringify(build)}, packs = ${JSON.stringify(packs)};
    const cache = createPlatformLanguagePackCache(storage, 'web', navigator.locks);
    window.fixture = {
      async seed() { await storage.setItem('private.sentinel', 'KEEP'); },
      async write(index) { const p = packs[index]; const release = { scope: build.scope, active: p.pin, fallback: null };
        await cache.open(build, release).setItem(languagePackCacheKey(build, p.pin), p.raw); },
      async sweep() { await cache.open(build, {scope:build.scope,active:null,fallback:null}).prune(); },
      async read(index) { const p = packs[index]; return cache.open(build, { scope:build.scope,active:p.pin,fallback:null }).getItem(languagePackCacheKey(build,p.pin)); },
      async state() { const keys = (await storage.getAllKeys()).filter(isLanguagePackCacheKey);
        const rows = await Promise.all(keys.map(async key => [key, await storage.getItem(key)]));
        return { keys, bytes: rows.reduce((n,row)=>n+new TextEncoder().encode(row[1]).byteLength,0), sentinel:await storage.getItem('private.sentinel') }; },
      async unlocked() { const p=packs[23]; try { await createPlatformLanguagePackCache(storage,'web').open(build,
        {scope:build.scope,active:p.pin,fallback:null}).setItem(languagePackCacheKey(build,p.pin),p.raw); return false; }
        catch(error) { return error.message==='CACHE_COORDINATION_UNAVAILABLE'; } }
    };
  ` }, bundle: true, write: false, platform: 'browser', format: 'iife' }).outputFiles[0].contents;
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET') return res.writeHead(405).end();
    if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Local cache acceptance</title><script src="/fixture.js"></script>');
    if (req.url === '/fixture.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(built);
    res.writeHead(404).end();
  });
  let browser;
  const check = async (name, work) => { await work(); checks.push({ name, status: 'PASS' }); };
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true }); const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      external.push(route.request().url()); return route.abort();
    });
    const a = await context.newPage(), b = await context.newPage();
    for (const page of [a, b]) { page.on('pageerror', e => errors.push(e.message)); await page.goto(origin); await page.waitForFunction(() => !!window.fixture); }
    await check('Actual Chromium Web Locks and installed web AsyncStorage are available on isolated origin', async () => {
      assert.equal(await a.evaluate(() => typeof navigator.locks?.request), 'function'); await a.evaluate(() => window.fixture.seed());
    });
    await check('Two real tabs repeatedly replace packs without growing the retained cache or touching other data', async () => {
      await Promise.all([a.evaluate(async () => { for (let i=0;i<12;i++) await window.fixture.write(i); }),
        b.evaluate(async () => { for (let i=12;i<24;i++) await window.fixture.write(i); })]);
      const state = await b.evaluate(() => window.fixture.state()); assert.ok(state.keys.length <= 2);
      assert.ok(state.bytes <= 4 * 1024 * 1024); assert.equal(state.sentinel, 'KEEP');
    });
    await check('Stored package survives real page reload with fresh trusted selection', async () => {
      await b.evaluate(() => window.fixture.write(23)); await b.reload(); await b.waitForFunction(() => !!window.fixture);
      assert.equal(await b.evaluate(() => window.fixture.read(23)), packs[23].raw);
    });
    await check('Closing a lock-owning tab releases another tab without a stuck cache operation', async () => {
      await a.evaluate(() => { window.held = navigator.locks.request('kurdlove.language-pack.v1', async () => {
        window.lockHeld = true; await new Promise(() => {}); }); });
      await a.waitForFunction(() => window.lockHeld === true);
      const waiting = b.evaluate(() => window.fixture.write(22)); await a.close(); await waiting;
      assert.equal(await b.evaluate(() => window.fixture.read(22)), packs[22].raw);
    });
    await check('Missing lock support refuses persistence rather than changing stored data', async () => {
      const before = await b.evaluate(() => window.fixture.state()); assert.equal(await b.evaluate(() => window.fixture.unlocked()), true);
      assert.deepEqual(await b.evaluate(() => window.fixture.state()), before);
    });
    await check('Explicit withdrawal removes managed web cache only and no external requests occurred', async () => {
      await b.evaluate(() => window.fixture.sweep()); const state = await b.evaluate(() => window.fixture.state());
      assert.equal(state.keys.length, 0); assert.equal(state.sentinel, 'KEEP'); assert.deepEqual(external, []); assert.deepEqual(errors, []);
    });
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'browser-results.json'), JSON.stringify({ task: 'C02', ok: true, checks, external, errors,
      sourceSha256: sha(fs.readFileSync('rork-2026-main/expo/lib/i18n/languagePackCache.ts')),
      browser: await browser.version(), actualNativeStorage: false, realAccounts: false, published: false,
      boundary: 'Isolated Chromium with real Web Locks and installed AsyncStorage web adapter; not Safari or native device storage acceptance.' }, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ ok: true, groups: checks.length }));
  } finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
