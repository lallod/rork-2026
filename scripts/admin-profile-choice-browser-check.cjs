const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict'), crypto = require('node:crypto'), esbuild = require('esbuild');
const ExcelJS = require('../apps/web/node_modules/exceljs');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..');
const uuid = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sorani = '\u0626\u06d5\u0646\u062f\u0627\u0632\u06cc\u0627\u0631';
function fixture() {
  return { format: 'kurdlove.profile-choice-source.v1', scope: { environment: 'local-fixture', project: 'isolated-profile-preview', sourceLocale: 'en-US' },
    capturedAt: '2026-10-07T00:00:00.000Z',
    groups: [{ id: uuid(1), slug: 'occupation', label: 'Occupation', description: 'Choose {count} fields.', active: true, sort_order: 0 },
      { id: uuid(2), slug: 'retired', label: 'Retired', description: null, active: false, sort_order: 1 }],
    options: Array.from({ length: 25 }, (_, n) => ({ id: uuid(n + 10), group_slug: n === 24 ? 'retired' : 'occupation',
      value: n ? `option-${n}` : 'engineer-code', label: n ? `Option ${n}` : 'Engineer', keywords: n ? [] : ['work', 'work'], active: true, sort_order: n })) };
}

function previewServer() {
  const build = esbuild.buildSync({ stdin: { contents: `
    import React, {useState} from 'react'; import {createRoot} from 'react-dom/client';
    import LanguageCenter from './app/admin/LanguageCenter';
    import ProfileChoiceReview from './app/admin/ProfileChoiceReview';
    import styles from './app/admin/LanguageCenter.module.css';
    function Harness() { const [locale, setLocale] = useState('ckb'), [visible, show] = useState(true);
      return <section className={styles.root}><label>Preview language<select aria-label="Preview language" value={locale} onChange={e=>setLocale(e.target.value)}><option value="ckb">Sorani</option><option value="en">English</option></select></label>
        <button onClick={()=>show(!visible)}>Toggle fixture panel</button>{visible ? <ProfileChoiceReview locale={locale}/> : null}</section>; }
    createRoot(document.getElementById('root')).render(new URLSearchParams(location.search).has('panel') ? <Harness/> : <LanguageCenter/>);
    `, loader: 'tsx', resolveDir: path.join(root, 'apps/web') }, bundle: true, jsx: 'automatic', platform: 'browser', format: 'esm',
    outfile: 'preview/preview.js', external: ['/fonts/*'], write: false });
  const assets = new Map(build.outputFiles.map(file => [`/${path.basename(file.path)}`, file.contents]));
  const workers = esbuild.buildSync({ entryPoints: ['apps/web/app/admin/profileChoiceWorkbook.worker.ts', 'apps/web/app/admin/languageWorkbook.worker.ts', 'apps/web/app/admin/languageImport.worker.ts'],
    bundle: true, platform: 'browser', format: 'iife', outdir: 'preview/workers', write: false });
  for (const file of workers.outputFiles) assets.set(`/${path.basename(file.path).replace(/\.js$/, '.ts')}`, file.contents);
  assets.set('/fonts/Rudaw-Regular.ttf', fs.readFileSync('apps/web/public/fonts/Rudaw-Regular.ttf'));
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KurdLove language center - local file preview</title><link rel="stylesheet" href="/preview.css"><style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#202720;font:14px Arial,sans-serif}main{max-width:1180px;margin:auto;padding:16px}button,input,select{font:inherit}</style><main id="root"></main><script type="module" src="/preview.js"></script></html>';
  return http.createServer((request, response) => {
    if (request.method !== 'GET') { response.writeHead(405).end(); return; }
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    if (pathname === '/') { response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(html); return; }
    const bytes = assets.get(pathname);
    if (!bytes) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': pathname.endsWith('.css') ? 'text/css' : pathname.endsWith('.ttf') ? 'font/ttf' : 'text/javascript', 'Cache-Control': 'no-store' }).end(bytes);
  });
}

async function main() {
  const args = process.argv.slice(2), serve = args[0] === '--preview';
  let port = 0;
  if (serve) { assert.deepEqual(args.slice(0, 2), ['--preview', '--port']); assert.equal(args.length, 3); port = Number(args[2]); assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535); }
  const out = serve ? null : args.length ? outputPath(args) : path.join(root, 'tmp/c02-profile-choice-browser-check');
  const server = previewServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  if (serve) { console.log(`Local language center: ${origin}; no Auth, database or remote API. No source loaded automatically.`); return; }
  fs.mkdirSync(out, { recursive: true });
  const checks = [], errors = [], external = [], layouts = [];
  const check = async (name, run) => { try { await run(); checks.push({ name, status: 'PASS' }); console.log('PASS', name); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; } };
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
    await context.route('**/*', route => {
      const request = route.request();
      if (new URL(request.url()).origin === origin && request.method() === 'GET') return route.continue();
      external.push({ method: request.method(), url: request.url() }); return route.abort();
    });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(15000);
    const source = fixture();
    const panel = page.getByRole('region', { name: 'Profile choice translations', exact: true });
    const loadSource = async (input = source, name = 'source.json') => {
      await page.getByLabel('Profile-choice source snapshot', { exact: true }).setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(input)) });
      await panel.getByRole('status').filter({ hasText: 'source fields loaded' }).waitFor();
    };
    const importWorkbook = async bytes => {
      await page.getByLabel('Profile-choice translation workbook', { exact: true }).setInputFiles({ name: 'profile-translations.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: bytes });
      await panel.getByRole('status').filter({ hasText: /proposed translations|validation issues|could not be processed/ }).waitFor();
    };
    const exportWorkbook = async () => {
      const waiting = page.waitForEvent('download'); await panel.getByRole('button', { name: 'Export profile Excel', exact: true }).click();
      const download = await waiting; const bytes = fs.readFileSync(await download.path());
      await panel.getByRole('status').filter({ hasText: 'Download requested' }).waitFor();
      return { bytes, filename: download.suggestedFilename() };
    };
    let baseline, proposal, reviewResponse, loadedResponse;
    await page.goto(origin);
    await check('Existing LanguageCenter mounts an empty profile review without auto-reading or active write controls', async () => {
      await panel.getByRole('heading', { name: 'Profile choices', exact: true }).waitFor();
      assert.equal(await panel.getByRole('button', { name: 'Export profile Excel', exact: true }).isDisabled(), true);
      assert.equal(await panel.getByRole('button', { name: 'Check profile Excel', exact: true }).isDisabled(), true);
      assert.equal(await panel.getByRole('button', { name: /save|activate|publish/i }).count(), 0);
      assert.equal(await panel.locator('[data-profile-choice-id]').count(), 0);
    });
    await check('Explicit source intake shows declared scope, complete field count and bounded pagination', async () => {
      await loadSource(); assert.equal(await panel.locator('[data-profile-choice-id]').count(), 20);
      await panel.getByText('local-fixture / isolated-profile-preview', { exact: true }).waitFor();
      await panel.getByText('30 / 30 fields', { exact: true }).waitFor();
      await panel.getByRole('button', { name: 'Next profile-choice fields' }).click();
      assert.equal(await panel.locator('[data-profile-choice-id]').count(), 10);
      await panel.getByRole('button', { name: 'Previous profile-choice fields' }).click();
    });
    await check('Export includes all source fields despite a filtered preview; source IDs and RTL remain intact', async () => {
      await panel.getByRole('searchbox').fill('Engineer'); const result = await exportWorkbook(); baseline = result.bytes;
      assert.match(result.filename, /^kurdlove-profile-choices-ckb-IQ-v1-[a-f0-9]{12}\.xlsx$/);
      const book = new ExcelJS.Workbook(); await book.xlsx.load(baseline);
      assert.equal(book.getWorksheet('Profile choices').rowCount, 31);
      assert.equal(book.getWorksheet('Profile choices').getCell('B2').alignment.readingOrder, 'rtl');
      fs.writeFileSync(path.join(out, 'source-fixture.json'), JSON.stringify(source, null, 2) + '\n');
      fs.writeFileSync(path.join(out, 'blank-ckb.xlsx'), baseline);
      await panel.getByRole('searchbox').fill('');
    });
    const mutate = async fn => { const book = new ExcelJS.Workbook(); await book.xlsx.load(baseline); fn(book.getWorksheet('Profile choices')); return Buffer.from(await book.xlsx.writeBuffer()); };
    proposal = await mutate(sheet => { sheet.eachRow((row, index) => { if (index > 1 && row.getCell(1).value === 'Engineer') {
      row.getCell(2).value = sorani; row.getCell(3).value = '<img src=x onerror=alert(1)> Human review pending.';
    } }); });
    await check('Real file import displays Sorani proposal and literal comment without claiming approval', async () => {
      await importWorkbook(proposal); await panel.getByRole('status').filter({ hasText: '1 proposed translations; 29 missing' }).waitFor();
      const translated = panel.locator('[data-profile-choice-id]').filter({ hasText: sorani });
      await translated.getByText(sorani, { exact: true }).waitFor();
      assert.equal(await translated.locator('img').count(), 0); await translated.getByText('Unapproved proposal', { exact: true }).waitFor();
      fs.writeFileSync(path.join(out, 'proposal-ckb.xlsx'), proposal);
    });
    await check('Search, proposed/missing/inactive filters and empty results retain source semantics', async () => {
      const filter = panel.getByRole('combobox', { name: 'Profile-choice field filter' });
      await filter.selectOption('proposed'); assert.equal(await panel.locator('[data-profile-choice-id]').count(), 1);
      await filter.selectOption('missing'); await panel.getByText('29 / 30 fields', { exact: true }).waitFor();
      await filter.selectOption('inactive'); assert.equal(await panel.locator('[data-profile-choice-id]').count(), 2);
      await panel.getByRole('searchbox').fill('DOES_NOT_EXIST'); await panel.getByText('No profile-choice fields match these filters.', { exact: true }).waitFor();
      await filter.selectOption('all'); await panel.getByRole('searchbox').fill('');
    });
    await check('320/390/1440 layouts retain full text, RTL shaping font, 44px targets and keyboard identity disclosure', async () => {
      await panel.getByRole('combobox', { name: 'Profile-choice field filter' }).selectOption('proposed');
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const summary = panel.locator('summary').filter({ hasText: 'Field identity' });
        if (!(await summary.evaluate(el => el.parentElement.open))) { await summary.focus(); await page.keyboard.press('Enter'); }
        await page.evaluate(() => document.fonts.ready);
        const geometry = await panel.evaluate(element => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
          controls: [...element.querySelectorAll('button,select,summary,input')].filter(el => el.getClientRects().length).map(el => el.getBoundingClientRect().height),
          translations: [...element.querySelectorAll('p[lang="ckb"]')].map(el => ({ direction: getComputedStyle(el).direction, font: getComputedStyle(el).fontFamily })),
          font: document.fonts.check('16px AdminSoraniCatalog', '\u0626\u06d5') }));
        assert.ok(geometry.scroll <= geometry.width + 1); assert.ok(geometry.controls.every(height => height >= 43.5));
        assert.equal(geometry.font, true); assert.ok(geometry.translations.every(row => row.direction === 'rtl' && row.font.includes('AdminSoraniCatalog')));
        layouts.push({ viewport: width, ...geometry });
        await panel.screenshot({ path: path.join(out, `profile-review-${width}.png`) });
      }
    });
    await check('A changed protected ID invalidates import and removes the previous proposal', async () => {
      await importWorkbook(await mutate(sheet => { sheet.getCell('D2').value = 'tampered'; }));
      await panel.getByRole('region', { name: 'Profile-choice workbook issues' }).waitFor();
      assert.equal(await panel.getByText(sorani, { exact: true }).count(), 0);
      assert.equal(await panel.getByText('Unapproved proposal', { exact: true }).count(), 0);
    });
    await check('Long Sorani proposals stay bounded, scrollable and literal on a narrow screen', async () => {
      const long = (sorani + ' ').repeat(600);
      await importWorkbook(await mutate(sheet => { sheet.eachRow((row, index) => {
        if (index > 1 && row.getCell(1).value === 'Engineer') row.getCell(2).value = long;
      }); }));
      await panel.getByRole('combobox', { name: 'Profile-choice field filter' }).selectOption('proposed');
      const text = panel.locator('p[lang="ckb"]');
      assert.equal(await text.textContent(), long); assert.equal(await text.getAttribute('tabindex'), '0');
      const geometry = await text.evaluate(el => ({ height: el.getBoundingClientRect().height, scroll: el.scrollHeight, client: el.clientHeight }));
      assert.ok(geometry.height <= 201 && geometry.scroll > geometry.client);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
      await panel.screenshot({ path: path.join(out, 'profile-long-320.png') });
    });
    await check('Changed source fingerprint rejects an old workbook and never adopts its translations', async () => {
      await loadSource({ ...source, capturedAt: '2026-10-07T01:00:00.000Z' }); await importWorkbook(proposal);
      await panel.getByRole('status').filter({ hasText: 'validation issues' }).waitFor();
      assert.equal(await panel.getByText(sorani, { exact: true }).count(), 0);
    });
    await check('Empty snapshots show an empty state and do not create fallback data', async () => {
      await loadSource({ ...source, groups: [], options: [] });
      await panel.getByText('This snapshot has no profile-choice fields.', { exact: true }).waitFor();
    });
    await check('Rejected JSON and wrong file types clear prior source/export and proposal', async () => {
      await loadSource(); await importWorkbook(proposal);
      await page.getByLabel('Profile-choice source snapshot', { exact: true }).setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{bad') });
      await panel.getByRole('status').filter({ hasText: 'could not be processed' }).waitFor();
      assert.equal(await panel.getByRole('button', { name: 'Export profile Excel', exact: true }).isDisabled(), true);
      await page.getByLabel('Profile-choice source snapshot', { exact: true }).setInputFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('{}') });
      await panel.getByRole('status').filter({ hasText: 'at most 5 MB' }).waitFor();
      assert.equal(await panel.locator('[data-profile-choice-id]').count(), 0);
    });
    await check('Locale changes clear previous sources and require a locale-matching workbook', async () => {
      await loadSource(); await importWorkbook(proposal);
      await page.getByRole('combobox', { name: 'Preview language', exact: true }).selectOption('en');
      assert.equal(await panel.locator('[data-profile-choice-id]').count(), 0);
      await loadSource(); await importWorkbook(proposal);
      await panel.getByRole('status').filter({ hasText: 'validation issues' }).waitFor();
      const english = await exportWorkbook(); assert.match(english.filename, /en-US/);
      const book = new ExcelJS.Workbook(); await book.xlsx.load(english.bytes);
      assert.notEqual(book.getWorksheet('Profile choices').getCell('B2').alignment.readingOrder, 'rtl');
      await importWorkbook(english.bytes); await panel.getByRole('status').filter({ hasText: '0 proposed translations; 30 missing' }).waitFor();
      await page.getByRole('combobox', { name: 'Preview language', exact: true }).selectOption('ckb');
    });
    await check('Clear source removes proposal, comments, errors and export eligibility', async () => {
      await loadSource(); await importWorkbook(proposal);
      await panel.getByRole('button', { name: 'Clear profile-choice source' }).click();
      assert.equal(await panel.locator('[data-profile-choice-id]').count(), 0);
      assert.equal(await panel.getByRole('button', { name: 'Export profile Excel', exact: true }).isDisabled(), true);
      assert.equal(await panel.getByText('Translator comment', { exact: true }).count(), 0);
      await panel.getByRole('status').filter({ hasText: 'Source and preview cleared' }).waitFor();
    });
    // Capture real worker results, then deliberately replay them after cancellation/supersession.
    await page.goto(origin + '/?panel');
    await page.evaluate(() => {
      const RealWorker = window.Worker;
      window.profileWorkers = []; window.profileResponses = [];
      window.Worker = class {
        constructor(url) { this.real = new RealWorker(url); this.real.onmessage = event => { window.profileResponses.push(event.data); this.onmessage?.(event); };
          this.real.onerror = event => this.onerror?.(event); this.real.onmessageerror = event => this.onmessageerror?.(event); window.profileWorkers.push(this); }
        postMessage(payload, transfers) { this.payload = payload; if (!window.holdProfileWorker) this.real.postMessage(payload, transfers); }
        terminate() { this.terminated = true; this.real.terminate(); }
      };
    });
    await loadSource(); await importWorkbook(proposal);
    ({ loadedResponse, reviewResponse } = await page.evaluate(() => ({ loadedResponse: window.profileResponses.find(row => row.mode === 'source'), reviewResponse: window.profileResponses.find(row => row.mode === 'review') })));
    const hold = () => page.evaluate(() => { window.holdProfileWorker = true; });
    const beginReview = async () => {
      await page.getByLabel('Profile-choice translation workbook', { exact: true }).setInputFiles({ name: 'review.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: proposal });
      await panel.getByRole('button', { name: 'Cancel profile-choice operation' }).waitFor();
      await page.waitForFunction(() => window.profileWorkers.at(-1)?.payload?.mode === 'review' && !window.profileWorkers.at(-1).terminated);
    };
    await check('Cancellation terminates the worker and ignores an already queued successful result', async () => {
      await hold(); await beginReview();
      await panel.getByRole('button', { name: 'Cancel profile-choice operation' }).click();
      assert.equal(await page.evaluate(() => window.profileWorkers.at(-1).terminated), true);
      await page.evaluate(result => window.profileWorkers.at(-1).onmessage({ data: result }), reviewResponse);
      await panel.getByRole('status').filter({ hasText: 'Operation cancelled' }).waitFor();
      assert.equal(await panel.getByText(sorani, { exact: true }).count(), 0);
    });
    await check('Source replacement ignores a stale review result even with the same locale', async () => {
      await beginReview(); const oldIndex = await page.evaluate(() => window.profileWorkers.length - 1);
      await page.getByLabel('Profile-choice source snapshot', { exact: true }).setInputFiles({ name: 'replacement.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(source)) });
      await page.waitForFunction(() => window.profileWorkers.at(-1)?.payload?.mode === 'source');
      await page.evaluate(({ index, result }) => window.profileWorkers[index].onmessage({ data: result }), { index: oldIndex, result: reviewResponse });
      assert.equal(await panel.getByText(sorani, { exact: true }).count(), 0);
      assert.equal(await panel.getByRole('button', { name: 'Export profile Excel', exact: true }).isDisabled(), true);
      await page.evaluate(result => window.profileWorkers.at(-1).onmessage({ data: result }), loadedResponse);
      await panel.getByRole('status').filter({ hasText: 'source fields loaded' }).waitFor();
    });
    await check('Two overlapping imports cannot let the earlier result replace a newer rejection', async () => {
      await beginReview(); const oldIndex = await page.evaluate(() => window.profileWorkers.length - 1);
      await page.getByLabel('Profile-choice translation workbook', { exact: true }).setInputFiles({ name: 'newer.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: proposal });
      await page.waitForFunction(index => window.profileWorkers.length > index + 1, oldIndex);
      await page.evaluate(() => window.profileWorkers.at(-1).onmessage({ data: { status: 'error' } }));
      await page.evaluate(({ index, result }) => window.profileWorkers[index].onmessage({ data: result }), { index: oldIndex, result: reviewResponse });
      await panel.getByRole('status').filter({ hasText: 'could not be processed' }).waitFor();
      assert.equal(await panel.getByText(sorani, { exact: true }).count(), 0);
    });
    await check('A cancelled export cannot request a late download or retain a temporary object URL', async () => {
      await page.evaluate(() => { window.profileDownloads = 0; window.profileObjectUrls = 0;
        window.originalAnchorClick = HTMLAnchorElement.prototype.click; window.originalCreateUrl = URL.createObjectURL;
        HTMLAnchorElement.prototype.click = function() { window.profileDownloads++; };
        URL.createObjectURL = function(...args) { window.profileObjectUrls++; return window.originalCreateUrl(...args); }; });
      await panel.getByRole('button', { name: 'Export profile Excel', exact: true }).click();
      await page.waitForFunction(() => window.profileWorkers.at(-1)?.payload?.mode === 'export');
      await panel.getByRole('button', { name: 'Cancel profile-choice operation' }).click();
      await page.evaluate(({ base64, fingerprint }) => window.profileWorkers.at(-1).onmessage({ data: { status: 'ready', mode: 'export',
        buffer: Uint8Array.from(atob(base64), c => c.charCodeAt(0)).buffer, sourceFingerprint: fingerprint,
        filename: `kurdlove-profile-choices-ckb-IQ-v1-${fingerprint.slice(0, 12)}.xlsx` } }),
        { base64: baseline.toString('base64'), fingerprint: loadedResponse.loaded.catalog.sourceFingerprint });
      assert.deepEqual(await page.evaluate(() => ({ downloads: window.profileDownloads, urls: window.profileObjectUrls })), { downloads: 0, urls: 0 });
      await page.evaluate(() => { HTMLAnchorElement.prototype.click = window.originalAnchorClick; URL.createObjectURL = window.originalCreateUrl; });
    });
    await check('Delayed file reads cannot start a worker after cancellation', async () => {
      await page.evaluate(() => { window.originalArrayBuffer = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = function() { const file = this; return new Promise(resolve => { window.releaseProfileRead = async () => resolve(await window.originalArrayBuffer.call(file)); }); }; });
      const count = await page.evaluate(() => window.profileWorkers.length);
      await page.getByLabel('Profile-choice translation workbook', { exact: true }).setInputFiles({ name: 'slow.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: proposal });
      await panel.getByRole('button', { name: 'Cancel profile-choice operation' }).click();
      await page.evaluate(async () => { await window.releaseProfileRead(); File.prototype.arrayBuffer = window.originalArrayBuffer; });
      assert.equal(await page.evaluate(() => window.profileWorkers.length), count);
      await panel.getByRole('status').filter({ hasText: 'Operation cancelled' }).waitFor();
    });
    await check('Deadline terminates a stuck worker and rejects later success', async () => {
      await page.clock.install(); await beginReview(); await page.clock.fastForward(60001);
      await panel.getByRole('status').filter({ hasText: 'timed out' }).waitFor();
      assert.equal(await page.evaluate(() => window.profileWorkers.at(-1).terminated), true);
      await page.evaluate(result => window.profileWorkers.at(-1).onmessage({ data: result }), reviewResponse);
      assert.equal(await panel.getByText(sorani, { exact: true }).count(), 0);
    });
    await check('Worker errors, unreadable messages and cross-source responses fail without a preview', async () => {
      for (const kind of ['error', 'messageerror', 'wrong-mode', 'wrong-source']) {
        await beginReview();
        await page.evaluate(({ kind, result }) => { const worker = window.profileWorkers.at(-1);
          if (kind === 'error') worker.onerror({}); else if (kind === 'messageerror') worker.onmessageerror({});
          else worker.onmessage({ data: kind === 'wrong-mode' ? { ...result, mode: 'export' } : { ...result, review: { ...result.review, sourceFingerprint: '0'.repeat(64) } } });
        }, { kind, result: reviewResponse });
        await panel.getByRole('status').filter({ hasText: 'could not be processed' }).waitFor();
        assert.equal(await panel.getByText(sorani, { exact: true }).count(), 0);
      }
    });
    await check('Locale switch and unmount terminate pending work and ignore old callbacks', async () => {
      await beginReview(); const oldIndex = await page.evaluate(() => window.profileWorkers.length - 1);
      await page.getByRole('combobox', { name: 'Preview language' }).selectOption('en');
      await page.evaluate(({ index, result }) => window.profileWorkers[index].onmessage({ data: result }), { index: oldIndex, result: reviewResponse });
      assert.equal(await panel.locator('[data-profile-choice-id]').count(), 0);
      await page.getByRole('combobox', { name: 'Preview language' }).selectOption('ckb');
      await page.evaluate(() => { window.holdProfileWorker = false; }); await loadSource(); await hold(); await beginReview();
      await page.getByRole('button', { name: 'Toggle fixture panel' }).click();
      assert.equal(await page.evaluate(() => window.profileWorkers.at(-1).terminated), true);
      await page.evaluate(result => window.profileWorkers.at(-1).onmessage({ data: result }), reviewResponse);
      await page.getByRole('button', { name: 'Toggle fixture panel' }).click(); assert.equal(await panel.locator('[data-profile-choice-id]').count(), 0);
    });
    await check('No remote request, browser exception or persisted snapshot/proposal occurred', async () => {
      assert.deepEqual(external, []); assert.deepEqual(errors, []);
      assert.deepEqual(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length })), { local: 0, session: 0 });
    });
  } finally {
    if (browser) await browser.close(); await new Promise(resolve => server.close(resolve));
    const files = ['apps/web/app/admin/ProfileChoiceReview.tsx', 'apps/web/app/admin/LanguageCenter.tsx', 'apps/web/app/admin/profileChoiceWorkbook.ts',
      'apps/web/app/admin/profileChoiceWorkbook.worker.ts', 'scripts/admin-profile-choice-browser-check.cjs'];
    fs.writeFileSync(path.join(out, 'browser-results.json'), JSON.stringify({ checkedAt: new Date().toISOString(), ok: checks.length >= 22 && checks.every(row => row.status === 'PASS') && !errors.length && !external.length,
      checks, layouts, errors, external, sources: files.map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex') })),
      boundary: 'Local fixture files and isolated Chromium only. No live source, Auth, database, saved draft, activation or physical Excel acceptance.' }, null, 2) + '\n');
  }
  console.log(`${checks.length} profile-choice browser groups PASS`);
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { previewServer };
