const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const ExcelJS = require('../apps/web/node_modules/exceljs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
const mapping = require('../apps/web/app/admin/language-export.generated.json');
const reconciliation = require('../apps/web/app/admin/language-source.generated.json');
const root = path.resolve(__dirname, '..');

function previewServer() {
  const build = esbuild.buildSync({ stdin: { contents: `
    import React from 'react'; import { createRoot } from 'react-dom/client';
    import LanguageCenter from './app/admin/LanguageCenter';
    import LanguageReviewDetails from './app/admin/LanguageReviewDetails';
    import catalog from './app/admin/language-catalog.generated.json';
    import mapping from './app/admin/language-export.generated.json';
    import styles from './app/admin/LanguageCenter.module.css';
    const query = new URLSearchParams(location.search), id = query.get('fixture');
    const row = [...catalog.rows, ...mapping.dynamic, ...mapping.resources].find(row => row.id === id);
    createRoot(document.getElementById('root')).render(row
      ? <section className={styles.root}><LanguageReviewDetails id={row.id} source={row.source + (query.has('mismatch') ? ' changed' : '')} /></section>
      : <LanguageCenter />);
    `, loader: 'tsx', resolveDir: path.join(root, 'apps/web') }, jsx: 'automatic', bundle: true,
    platform: 'browser', format: 'esm', outfile: 'preview/preview.js', external: ['/fonts/*'], write: false });
  const assets = new Map(build.outputFiles.map(file => [`/${path.basename(file.path)}`, file.contents]));
  const workers = esbuild.buildSync({ entryPoints: ['apps/web/app/admin/languageWorkbook.worker.ts', 'apps/web/app/admin/languageImport.worker.ts'],
    bundle: true, platform: 'browser', format: 'iife', outdir: 'preview/workers', write: false });
  for (const file of workers.outputFiles) assets.set(`/${path.basename(file.path).replace(/\.js$/, '.ts')}`, file.contents);
  assets.set('/fonts/Rudaw-Regular.ttf', fs.readFileSync('apps/web/public/fonts/Rudaw-Regular.ttf'));
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>KurdLove language review - isolated local preview</title><link rel="stylesheet" href="/preview.css"><style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#202720;font:14px Arial,sans-serif}main{max-width:1180px;margin:auto;padding:16px}button,input,select{font:inherit}</style><main id="root"></main><script type="module" src="/preview.js"></script></html>';
  const server = http.createServer((request, response) => {
    if (request.method !== 'GET') { response.writeHead(405).end(); return; }
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/') { response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(html); return; }
    const bytes = assets.get(url.pathname);
    if (!bytes) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': url.pathname.endsWith('.css') ? 'text/css' : url.pathname.endsWith('.ttf') ? 'font/ttf' : 'text/javascript', 'Cache-Control': 'no-store' }).end(bytes);
  });
  return { server, assets };
}

async function main() {
  const args = process.argv.slice(2);
  const serve = args[0] === '--preview';
  let port = 0;
  if (serve) { assert.deepEqual(args.slice(0, 2), ['--preview', '--port']); assert.equal(args.length, 3);
    port = Number(args[2]); assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535); }
  const out = serve ? null : outputPath(args);
  const { server, assets } = previewServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  if (serve) { console.log(`Isolated language preview: ${origin}; no Auth, API or database client.`); return; }
  fs.mkdirSync(out, { recursive: true });
  let browser;
  const checks = [], errors = [], external = [], layouts = [];
  const check = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; } };
  const counts = new Map();
  for (const context of mapping.contexts) counts.set(context.runtimeId, (counts.get(context.runtimeId) || 0) + 1);
  const many = catalog.rows.find(row => counts.get(row.id) > 6);
  const missing = catalog.rows.find(row => !counts.has(row.id));
  const mapped = catalog.rows.find(row => counts.get(row.id) === 1);
  const recovered = catalog.rows.find(row => row.source === 'Notification setup could not be verified. Saved data was kept. Contact support before changing it; notifications may still arrive.');
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
    await context.route('**/*', route => {
      const request = route.request();
      if (new URL(request.url()).origin === origin && request.method() === 'GET') return route.continue();
      external.push({ method: request.method(), url: request.url() }); return route.abort();
    });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    const selectText = async row => {
      await page.getByRole('searchbox', { name: 'Search language catalog' }).fill(row.id);
      return page.locator(`[data-language-id="${row.id}"]`);
    };
    await check('Actual language center exposes recorded locations without inferring human approval', async () => {
      await page.getByRole('heading', { name: 'Languages', exact: true }).waitFor();
      const row = await selectText(many);
      await row.locator('summary').filter({ hasText: 'Review details' }).click();
      await row.getByText('Unclassified; approval blocked', { exact: true }).waitFor();
      assert.equal(await row.locator('ol li').count(), 6);
      assert.ok((await row.innerText()).includes('Historical lines; not current display proof'));
      await row.screenshot({ path: path.join(out, 'context-desktop.png') });
    });
    await check('Location pagination stays bounded and native disclosure works with the keyboard', async () => {
      const row = page.locator(`[data-language-id="${many.id}"]`);
      await row.getByRole('button', { name: 'Next recorded locations' }).click();
      await row.getByRole('status').filter({ hasText: 'Locations 7-' }).waitFor();
      assert.ok(await row.locator('ol li').count() <= 6);
      const summary = row.locator('summary').filter({ hasText: 'Review details' });
      await summary.focus(); await page.keyboard.press('Space');
      await row.getByText('Unclassified; approval blocked', { exact: true }).waitFor({ state: 'hidden' });
      await page.keyboard.press('Enter'); await row.getByText('Unclassified; approval blocked', { exact: true }).waitFor();
    });
    await check('Missing-context filter preserves exact counts, search and empty states', async () => {
      await page.getByRole('searchbox', { name: 'Search language catalog' }).fill('');
      await page.getByRole('combobox', { name: 'Recorded context', exact: true }).selectOption('missing');
      await page.getByText(`${mapping.counts.withoutContext} / ${catalog.rows.length} exact entries`, { exact: true }).waitFor();
      const row = await selectText(missing);
      await row.locator('summary').filter({ hasText: 'Review details' }).click();
      await row.getByText('No recorded location for this dictionary entry.', { exact: false }).waitFor();
      await page.getByRole('combobox', { name: 'Recorded context', exact: true }).selectOption('recorded');
      await page.getByText('No catalog entries match these filters.', { exact: true }).waitFor();
      await page.getByRole('combobox', { name: 'Recorded context', exact: true }).selectOption('all');
    });
    await check('Newly located source text is visible with current lines and filters without claiming approval', async () => {
      await page.getByRole('searchbox', { name: 'Search language catalog' }).fill('');
      await page.getByRole('combobox', { name: 'Recorded context', exact: true }).selectOption('current');
      await page.getByText(`${reconciliation.counts.locatedEntries} / ${catalog.rows.length} exact entries`, { exact: true }).waitFor();
      const row = await selectText(recovered);
      await row.locator('summary').filter({ hasText: 'Review details' }).click();
      const current = row.getByRole('region', { name: 'Current source occurrences', exact: true });
      const expected = reconciliation.occurrences.find(occurrence => occurrence.runtimeId === recovered.id);
      await current.getByText(expected.file, { exact: true }).first().waitFor();
      await current.getByText(`Current line ${expected.line}, column ${expected.column};`, { exact: false }).waitFor();
      assert.equal(await row.locator('ol li').count(), 0);
      await row.getByText('Unclassified; approval blocked', { exact: true }).waitFor();
      await row.screenshot({ path: path.join(out, 'recovered-source.png') });
      await page.getByRole('combobox', { name: 'Recorded context', exact: true }).selectOption('unlocated');
      await page.getByText('No catalog entries match these filters.', { exact: true }).waitFor();
      await page.getByRole('searchbox', { name: 'Search language catalog' }).fill('');
      await page.getByText(`${reconciliation.counts.notLocatedEntries} / ${catalog.rows.length} exact entries`, { exact: true }).waitFor();
      await page.getByRole('combobox', { name: 'Recorded context', exact: true }).selectOption('all');
      const manySource = catalog.rows.find(row => reconciliation.occurrences.filter(occurrence => occurrence.runtimeId === row.id).length > 6);
      const paged = await selectText(manySource); await paged.locator('summary').filter({ hasText: 'Review details' }).click();
      const list = paged.getByRole('region', { name: 'Current source occurrences', exact: true });
      await list.locator('li').first().waitFor();
      assert.equal(await list.locator('li').count(), 6);
      await list.getByRole('button', { name: 'Next source occurrences', exact: true }).click();
      await list.getByRole('status').filter({ hasText: 'Source occurrences 7-' }).waitFor();
      assert.ok(await list.locator('li').count() <= 6);
    });
    await check('Recovered long notification text retains bounded mobile layout and blocked approval', async () => {
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const row = await selectText(recovered);
        const summary = row.locator('summary').filter({ hasText: 'Review details' });
        if (!(await summary.evaluate(element => element.parentElement.open))) await summary.click();
        await row.getByText('Unclassified; approval blocked', { exact: true }).waitFor();
        await row.getByRole('region', { name: 'Current source occurrences', exact: true })
          .getByText('rork-2026-main/expo/lib/notifications/pushRegistrationStorage.ts', { exact: true }).waitFor();
        assert.ok((await row.innerText()).includes(recovered.source));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
        await row.screenshot({ path: path.join(out, `notification-source-${width}.png`) });
      }
    });
    await check('Desktop and narrow mobile layouts retain text, Sorani font and 44px controls', async () => {
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const row = await selectText(mapped);
        const summary = row.locator('summary').filter({ hasText: 'Review details' });
        if (!(await summary.evaluate(element => element.parentElement.open))) await summary.click();
        await row.getByText('Unclassified; approval blocked', { exact: true }).waitFor();
        await page.evaluate(() => document.fonts.ready);
        const geometry = await page.evaluate(() => ({ width: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
          controls: [...document.querySelectorAll('button,select,summary')].filter(element => element.getClientRects().length)
            .map(element => ({ height: element.getBoundingClientRect().height, label: element.getAttribute('aria-label') || element.textContent.slice(0, 40) })),
          sorani: document.fonts.check('16px AdminSoraniCatalog', '\u0626\u06d5') }));
        assert.ok(geometry.scroll <= geometry.width + 1); assert.equal(geometry.sorani, true);
        assert.ok(geometry.controls.every(item => item.height >= 43.5), JSON.stringify(geometry.controls));
        layouts.push({ viewport: width, ...geometry });
        await row.screenshot({ path: path.join(out, `context-${width}.png`) });
      }
    });
    await check('Rule details expose critical review, explicit line constraints, quantity branches and resource limits', async () => {
      const critical = catalog.rows.find(row => reconciliation.occurrences.some(value => value.runtimeId === row.id && value.file.endsWith('/app/auth.tsx')));
      let row = await selectText(critical);
      await row.locator('summary').filter({ hasText: 'Review details' }).click();
      await row.getByText(/auth.*conservative source-area rule/).waitFor();
      for (const kind of ['render', 'quantityBranch']) {
        const occurrence = reconciliation.occurrences.find(value => value[kind] && reconciliation.occurrences.filter(other => other.runtimeId === value.runtimeId).slice(0, 6).some(other => other.id === value.id));
        const text = catalog.rows.find(value => value.id === occurrence.runtimeId);
        await page.goto(`${origin}/?fixture=${text.id}`);
        row = page.locator('main'); await row.locator('summary').filter({ hasText: 'Review details' }).click();
        const matching = row.getByText(kind === 'render' ? 'Explicit maximum:' : 'Quantity branch at line', { exact: false });
        await matching.first().waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
        await row.screenshot({ path: path.join(out, `rules-${kind}-320.png`) });
      }
      const resource = mapping.resources.find(value => value.key === 'store.apple.keywords');
      await page.goto(`${origin}/?fixture=${resource.id}`);
      await page.locator('summary').filter({ hasText: 'Review details' }).click();
      await page.getByText('100 UTF-8 bytes; local submission check', { exact: true }).waitFor();
      await page.goto(origin);
    });
    await check('Actual exported workbook can be edited and its proposed change displays the same context', async () => {
      await page.setViewportSize({ width: 1000, height: 900 });
      const downloadPromise = page.waitForEvent('download', { timeout: 90000 });
      await page.getByRole('button', { name: 'Export Excel', exact: true }).click();
      const download = await downloadPromise;
      const book = new ExcelJS.Workbook(); await book.xlsx.readFile(await download.path());
      assert.equal(book.getWorksheet('Guide').getCell('B2').value, 'kurdlove.translation-review.v3');
      assert.equal(book.getWorksheet('Current sources').rowCount, reconciliation.occurrences.length + reconciliation.dynamicOccurrences.length + 1);
      const number = catalog.rows.findIndex(row => row.id === mapped.id) + 2;
      book.getWorksheet('Translations').getCell(number, 2).value = mapped.translation + ' \u06cc';
      await page.getByLabel('Translation workbook', { exact: true }).setInputFiles({ name: download.suggestedFilename(),
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await book.xlsx.writeBuffer()) });
      const review = page.getByRole('region', { name: 'Workbook review', exact: true });
      await review.getByText('1 proposed cell changes. Preview only; nothing is saved.', { exact: true }).waitFor({ timeout: 90000 });
      await review.locator('summary').filter({ hasText: 'Review details' }).click();
      const expected = mapping.contexts.find(context => context.runtimeId === mapped.id);
      await review.locator('ol').getByText(expected.file, { exact: true }).waitFor();
      assert.equal(await review.locator('ol li').count(), 1);
      await review.screenshot({ path: path.join(out, 'workbook-context.png') });
      await page.getByRole('combobox', { name: 'Preview language', exact: true }).selectOption('en');
      assert.equal(await review.locator('article').count(), 0);
    });
    await check('Native permission proposals export scoped iOS files from the actual Excel workflow', async () => {
      await page.getByRole('combobox', { name: 'Preview language', exact: true }).selectOption('ckb');
      const downloading = page.waitForEvent('download', { timeout: 90000 });
      await page.getByRole('button', { name: 'Export Excel', exact: true }).click();
      const workbookDownload = await downloading, book = new ExcelJS.Workbook();
      await book.xlsx.readFile(await workbookDownload.path());
      book.getWorksheet('Resources').getCell(2, 2).value += ' "KurdLove"\n\u0626\u200c\u0626';
      book.getWorksheet('Resources').getCell(2, 3).value = 'PRIVATE_COMMENT_NOT_FOR_BUILD';
      await page.getByLabel('Translation workbook', { exact: true }).setInputFiles({ name: workbookDownload.suggestedFilename(),
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await book.xlsx.writeBuffer()) });
      const review = page.getByRole('region', { name: 'Workbook review', exact: true });
      await review.getByText('2 proposed cell changes. Preview only; nothing is saved.', { exact: true }).waitFor({ timeout: 90000 });
      const native = page.getByRole('region', { name: 'Native permission review', exact: true });
      await native.getByRole('button', { name: 'Export iOS review files', exact: true }).waitFor();
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
        const bounds = await native.getByRole('button').boundingBox(); assert.ok(bounds.height >= 44);
        await native.screenshot({ path: path.join(out, `native-permission-${width}.png`) });
      }
      const zipDownloading = page.waitForEvent('download');
      await native.getByRole('button', { name: 'Export iOS review files', exact: true }).click();
      const zipDownload = await zipDownloading;
      assert.match(zipDownload.suggestedFilename(), /^kurdlove-ios-permissions-ckb-[a-f0-9]{12}-review\.zip$/);
      const { ZipReader, Uint8ArrayReader, TextWriter } = require('../apps/web/node_modules/@zip.js/zip.js');
      const reader = new ZipReader(new Uint8ArrayReader(fs.readFileSync(await zipDownload.path())), { useWebWorkers: false });
      try {
        const entries = await reader.getEntries();
        assert.deepEqual(entries.map(row => row.filename), ['ckb.lproj/InfoPlist.strings', 'en.lproj/InfoPlist.strings', 'review-manifest.json']);
        const manifest = JSON.parse(await entries[2].getData(new TextWriter()));
        assert.equal(manifest.locale, 'ckb-IQ'); assert.equal(manifest.iosLanguage, 'ckb');
        assert.equal(manifest.approval, 'not-granted'); assert.equal(manifest.excludedChanges, 1);
        assert.equal(manifest.resources.length, 4);
        for (const entry of entries) assert.doesNotMatch(await entry.getData(new TextWriter()), /PRIVATE_COMMENT_NOT_FOR_BUILD/);
        fs.writeFileSync(path.join(out, 'browser-native-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
      } finally { await reader.close(); }
      await native.getByRole('status').filter({ hasText: 'Nothing was installed or activated' }).waitFor();
    });
    await check('Clearing a workbook cancels an in-flight native export without downloading stale files', async () => {
      await page.evaluate(() => {
        const original = crypto.subtle.digest.bind(crypto.subtle);
        window.__nativeRelease = null;
        crypto.subtle.digest = (...args) => new Promise(resolve => { window.__nativeRelease = async () => resolve(await original(...args)); });
        window.__nativeRestore = () => { crypto.subtle.digest = original; };
      });
      let downloads = 0;
      const onDownload = () => downloads++;
      page.on('download', onDownload);
      await page.getByRole('button', { name: 'Export iOS review files', exact: true }).click();
      await page.waitForFunction(() => typeof window.__nativeRelease === 'function');
      await page.getByRole('button', { name: 'Clear workbook preview', exact: true }).click();
      await page.evaluate(async () => { window.__nativeRestore(); await window.__nativeRelease(); });
      await page.waitForTimeout(800);
      assert.equal(downloads, 0); page.off('download', onDownload);
      assert.equal(await page.getByRole('region', { name: 'Native permission review', exact: true }).count(), 0);
      await page.getByRole('combobox', { name: 'Preview language', exact: true }).selectOption('en');
      assert.equal(await page.getByRole('button', { name: 'Export iOS review files', exact: true }).count(), 0);
    });
    await check('Store review shows all eight fields, missing Sorani and provider locale boundaries on narrow screens', async () => {
      await page.getByRole('combobox', { name: 'Preview language', exact: true }).selectOption('ckb');
      const downloading = page.waitForEvent('download', { timeout: 90000 });
      await page.getByRole('button', { name: 'Export Excel', exact: true }).click();
      const workbookDownload = await downloading, book = new ExcelJS.Workbook();
      await book.xlsx.readFile(await workbookDownload.path());
      const row = mapping.resources.findIndex(row => row.key === 'store.apple.subtitle') + 2;
      book.getWorksheet('Resources').getCell(row, 2).value = '\u06a9\u0648\u0631\u062f\u06cc \u0626\u200c\u0626';
      book.getWorksheet('Resources').getCell(row, 3).value = 'PRIVATE_STORE_REVIEW_COMMENT';
      await page.getByLabel('Translation workbook', { exact: true }).setInputFiles({ name: workbookDownload.suggestedFilename(),
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await book.xlsx.writeBuffer()) });
      const store = page.getByRole('region', { name: 'Store text review', exact: true });
      await store.getByText('1 / 8 text fields present. 7 missing translations.', { exact: true }).waitFor({ timeout: 90000 });
      await store.getByText('Sorani is not listed as a store-listing language', { exact: false }).waitFor();
      assert.equal(await store.getByRole('link').count(), 2);
      const summary = store.locator('summary'); await summary.focus(); await page.keyboard.press('Enter');
      assert.equal(await store.locator('li').count(), 8);
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
        assert.ok((await store.getByRole('button').boundingBox()).height >= 44);
        assert.ok((await summary.boundingBox()).height >= 44);
        await store.screenshot({ path: path.join(out, `store-review-${width}.png`) });
      }
      const zipDownloading = page.waitForEvent('download');
      await store.getByRole('button', { name: 'Export store review files', exact: true }).click();
      const zipDownload = await zipDownloading;
      assert.match(zipDownload.suggestedFilename(), /^kurdlove-store-texts-ckb-[a-f0-9]{12}-review\.zip$/);
      const { ZipReader, Uint8ArrayReader, TextWriter } = require('../apps/web/node_modules/@zip.js/zip.js');
      const reader = new ZipReader(new Uint8ArrayReader(fs.readFileSync(await zipDownload.path())), { useWebWorkers: false });
      try {
        const entries = await reader.getEntries(); assert.equal(entries.length, 10);
        assert.equal(entries.filter(row => row.filename.startsWith('review/')).length, 1);
        const manifest = JSON.parse(await entries.find(row => row.filename === 'review-manifest.json').getData(new TextWriter()));
        assert.equal(manifest.completeness.present, 1); assert.equal(manifest.completeness.missing.length, 7);
        assert.equal(manifest.publishReady, false); assert.deepEqual(manifest.portalLocale, { apple: null, google: null });
        for (const entry of entries) assert.doesNotMatch(await entry.getData(new TextWriter()), /PRIVATE_STORE_REVIEW_COMMENT/);
        fs.writeFileSync(path.join(out, 'browser-store-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
      } finally { await reader.close(); }
      await store.getByRole('status').filter({ hasText: 'Nothing was uploaded or published' }).waitFor();
    });
    await check('A store export failure does not download a file or report success and allows retry', async () => {
      await page.evaluate(() => {
        const original = crypto.subtle.digest.bind(crypto.subtle);
        window.__storeRestore = () => { crypto.subtle.digest = original; };
        crypto.subtle.digest = () => Promise.reject(new Error('Simulated hashing failure'));
      });
      let downloads = 0; const onDownload = () => downloads++; page.on('download', onDownload);
      const store = page.getByRole('region', { name: 'Store text review', exact: true });
      await store.getByRole('button', { name: 'Export store review files', exact: true }).click();
      await store.getByRole('status').filter({ hasText: 'Could not export store text' }).waitFor();
      assert.equal(downloads, 0); assert.equal(await store.getByRole('button').isEnabled(), true);
      await page.evaluate(() => window.__storeRestore()); page.off('download', onDownload);
    });
    await check('Language change cancels a pending store export and clears its preview', async () => {
      await page.evaluate(() => {
        const original = crypto.subtle.digest.bind(crypto.subtle);
        window.__storeRelease = null; window.__storeRestore = () => { crypto.subtle.digest = original; };
        crypto.subtle.digest = (...args) => new Promise(resolve => { window.__storeRelease = async () => resolve(await original(...args)); });
      });
      let downloads = 0; const onDownload = () => downloads++; page.on('download', onDownload);
      await page.getByRole('button', { name: 'Export store review files', exact: true }).click();
      await page.waitForFunction(() => typeof window.__storeRelease === 'function');
      await page.getByRole('combobox', { name: 'Preview language', exact: true }).selectOption('en');
      await page.evaluate(async () => { window.__storeRestore(); await window.__storeRelease(); });
      await page.waitForTimeout(800);
      assert.equal(downloads, 0); page.off('download', onDownload);
      assert.equal(await page.getByRole('region', { name: 'Store text review', exact: true }).count(), 0);
    });
    await check('Private push Excel review exports only literal text and fits desktop/mobile RTL', async () => {
      await page.goto(origin);
      await page.getByRole('combobox', { name: 'Preview language', exact: true }).selectOption('ckb');
      const downloading = page.waitForEvent('download', { timeout: 90000 });
      await page.getByRole('button', { name: 'Export Excel', exact: true }).click();
      const workbookDownload = await downloading, book = new ExcelJS.Workbook();
      await book.xlsx.readFile(await workbookDownload.path());
      const row = mapping.resources.findIndex(row => row.key === 'push.privateMessageTitle') + 2;
      const text = mapping.resources[row - 2].translation + ' \u0626\u200c\u0626 <b>literal</b>';
      book.getWorksheet('Resources').getCell(row, 2).value = text;
      book.getWorksheet('Resources').getCell(row, 3).value = 'PRIVATE_PUSH_REVIEW_COMMENT';
      await page.getByLabel('Translation workbook', { exact: true }).setInputFiles({ name: workbookDownload.suggestedFilename(),
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await book.xlsx.writeBuffer()) });
      const push = page.getByRole('region', { name: 'Private notification review', exact: true });
      await push.getByText(text, { exact: true }).waitFor({ timeout: 90000 });
      assert.equal(await push.locator('[dir="rtl"][lang="ckb-IQ"]').count(), 2);
      assert.equal(await push.locator('b').count(), 0);
      await push.getByText('Existing review draft', { exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      const family = await push.locator('[lang="ckb-IQ"]').first().evaluate(node => getComputedStyle(node).fontFamily);
      assert.ok(family.includes('AdminSoraniCatalog'));
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
        assert.ok((await push.getByRole('button').boundingBox()).height >= 44);
        await push.screenshot({ path: path.join(out, `push-review-${width}.png`) });
      }
      const fileDownloading = page.waitForEvent('download');
      await push.getByRole('button', { name: 'Export private notification review', exact: true }).click();
      const download = await fileDownloading;
      assert.match(download.suggestedFilename(), /^kurdlove-private-push-ckb-[a-f0-9]{12}-review\.json$/);
      const raw = fs.readFileSync(await download.path(), 'utf8'), result = JSON.parse(raw);
      assert.doesNotMatch(raw, /PRIVATE_PUSH_REVIEW_COMMENT/);
      assert.equal(result.resources.length, 2); assert.equal(result.preview.title, text);
      assert.deepEqual(Object.keys(result.preview).sort(), ['body', 'title']);
      assert.equal(result.runtimeReady, false); assert.equal(result.approval, 'not-granted');
      assert.equal(result.delivery, 'not-requested');
      assert.equal(result.previewSha256, crypto.createHash('sha256').update(JSON.stringify(result.preview)).digest('hex'));
      fs.writeFileSync(path.join(out, 'browser-push-review.json'), raw);
      await push.getByRole('status').filter({ hasText: 'No notification was sent or activated' }).waitFor();
    });
    await check('A private push export failure produces no download or false success and allows retry', async () => {
      await page.evaluate(() => {
        const original = crypto.subtle.digest.bind(crypto.subtle);
        window.__pushRestore = () => { crypto.subtle.digest = original; };
        crypto.subtle.digest = () => Promise.reject(new Error('Simulated hashing failure'));
      });
      let downloads = 0; const onDownload = () => downloads++; page.on('download', onDownload);
      const push = page.getByRole('region', { name: 'Private notification review', exact: true });
      await push.getByRole('button').click();
      await push.getByRole('status').filter({ hasText: 'Could not export private notification text' }).waitFor();
      assert.equal(downloads, 0); assert.equal(await push.getByRole('button').isEnabled(), true);
      await page.evaluate(() => window.__pushRestore()); page.off('download', onDownload);
    });
    await check('Language change invalidates pending private push export and removes the old locale', async () => {
      await page.evaluate(() => {
        const original = crypto.subtle.digest.bind(crypto.subtle);
        window.__pushRelease = null; window.__pushRestore = () => { crypto.subtle.digest = original; };
        crypto.subtle.digest = (...args) => new Promise(resolve => { window.__pushRelease = async () => resolve(await original(...args)); });
      });
      let downloads = 0; const onDownload = () => downloads++; page.on('download', onDownload);
      await page.getByRole('button', { name: 'Export private notification review', exact: true }).click();
      await page.waitForFunction(() => typeof window.__pushRelease === 'function');
      await page.getByRole('combobox', { name: 'Preview language', exact: true }).selectOption('en');
      await page.evaluate(async () => { window.__pushRestore(); await window.__pushRelease(); });
      await page.waitForTimeout(800); assert.equal(downloads, 0); page.off('download', onDownload);
      assert.equal(await page.getByRole('region', { name: 'Private notification review', exact: true }).count(), 0);
    });
    await check('A valid workbook with overlong private push text cannot produce an export', async () => {
      const downloading = page.waitForEvent('download', { timeout: 90000 });
      await page.getByRole('button', { name: 'Export Excel', exact: true }).click();
      const download = await downloading, book = new ExcelJS.Workbook(); await book.xlsx.readFile(await download.path());
      book.getWorksheet('Resources').getCell(mapping.resources.findIndex(row => row.key === 'push.privateMessageBody') + 2, 2).value = 'x'.repeat(241);
      await page.getByLabel('Translation workbook', { exact: true }).setInputFiles({ name: download.suggestedFilename(),
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await book.xlsx.writeBuffer()) });
      const push = page.getByRole('region', { name: 'Private notification review', exact: true });
      await push.getByRole('alert').waitFor({ timeout: 90000 });
      assert.equal(await push.getByRole('button').count(), 0);
      assert.equal(await push.getAttribute('aria-busy'), 'false');
      await page.getByRole('button', { name: 'Clear workbook preview', exact: true }).click();
      assert.equal(await push.count(), 0);
    });
    await check('Dynamic source details preserve bounded layout and blocked approval', async () => {
      const located = mapping.dynamic.find(row => reconciliation.dynamicOccurrences.some(value => value.entryId === row.id));
      const expected = reconciliation.dynamicOccurrences.find(row => row.entryId === located.id);
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${origin}/?fixture=${located.id}`);
        await page.locator('summary').filter({ hasText: 'Review details' }).click();
        const region = page.getByRole('region', { name: 'Current source occurrences', exact: true });
        await region.getByText(expected.file, { exact: true }).first().waitFor();
        await region.getByText('Located text still needs runtime mapping / adapter', { exact: false }).waitFor();
        await page.getByText('Unclassified; approval blocked', { exact: true }).waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
        assert.ok(await region.locator('li').count() <= 6);
        await page.locator('main').screenshot({ path: path.join(out, `dynamic-${width}.png`) });
      }
    });
    await check('Historical correction shows both exact expressions without clipping or granting approval', async () => {
      const correction = reconciliation.corrections[0], original = mapping.dynamic.find(row => row.id === correction.entryId);
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${origin}/?fixture=${original.id}`);
        await page.locator('summary').filter({ hasText: 'Review details' }).click();
        const section = page.getByRole('region', { name: 'Historical source correction', exact: true });
        await section.getByText(original.source, { exact: true }).waitFor();
        await section.getByText(correction.currentSource, { exact: true }).waitFor();
        await section.getByText(correction.id, { exact: true }).waitFor();
        await page.getByText('Unclassified; approval blocked', { exact: true }).waitFor();
        await page.getByText('documented historical correction; exact current expression', { exact: false }).waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
        await page.locator('main').screenshot({ path: path.join(out, `correction-${width}.png`) });
      }
    });
    await check('Plain dynamic-registry values show their actual syntax without becoming runtime approvals', async () => {
      const occurrence = reconciliation.dynamicOccurrences.find(row => row.kind === 'registered-literal');
      const source = mapping.dynamic.find(row => row.id === occurrence.entryId);
      await page.setViewportSize({ width: 320, height: 900 });
      await page.goto(`${origin}/?fixture=${source.id}`);
      await page.locator('summary').filter({ hasText: 'Review details' }).click();
      const region = page.getByRole('region', { name: 'Current source occurrences', exact: true });
      await region.getByText('Literal value in dynamic registry', { exact: false }).first().waitFor();
      await page.getByText('Unclassified; approval blocked', { exact: true }).waitFor();
      await page.getByText('Review material only; no runtime override.', { exact: true }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
      await page.locator('main').screenshot({ path: path.join(out, 'registered-literal-320.png') });
    });
    await check('Dynamic, resource and mismatched-source details cannot masquerade as reviewed runtime strings', async () => {
      for (const row of [mapping.dynamic[0], mapping.resources[0]]) {
        await page.goto(`${origin}/?fixture=${row.id}`);
        await page.locator('summary').filter({ hasText: 'Review details' }).click();
        await page.getByText('Review material only; no runtime override.', { exact: true }).waitFor();
        assert.equal(await page.locator('ol li').count(), 0);
      }
      await page.goto(`${origin}/?fixture=${mapped.id}&mismatch=1`);
      await page.locator('summary').filter({ hasText: 'Review details' }).click();
      await page.getByRole('alert').waitFor(); assert.equal(await page.locator('ol li').count(), 0);
    });
    await check('No external requests, account, storage or browser errors were used', async () => {
      assert.deepEqual(external, []); assert.deepEqual(errors, []);
      assert.deepEqual(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length })), { local: 0, session: 0 });
    });
  } catch (error) {
    if (!checks.some(row => row.status === 'FAIL')) checks.push({ name: 'Browser setup', status: 'FAIL', detail: error.message });
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
  const report = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'),
    scope: 'Isolated real React components, XLSX workers and Chromium; no admin login, Supabase, activation, Excel desktop client or physical mobile test.',
    checks, layouts, errors, external,
    bundles: [...assets].map(([file, bytes]) => ({ file, sha256: crypto.createHash('sha256').update(bytes).digest('hex') })) };
  fs.writeFileSync(path.join(out, 'browser-results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
module.exports = { previewServer };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
