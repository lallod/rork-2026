const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const ExcelJS = require('../apps/web/node_modules/exceljs');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const { outputPath } = require('./admin-language-draft-package.cjs');
const catalog = require('../apps/web/app/admin/language-catalog.generated.json');

async function main() {
  const out = outputPath(process.argv.slice(2));
  const build = esbuild.buildSync({ entryPoints: ['apps/web/app/admin/languageWorkbook.worker.ts', 'apps/web/app/admin/languageImport.worker.ts',
    'apps/web/app/admin/profileChoiceWorkbook.worker.ts', 'apps/web/app/admin/appContentWorkbook.worker.ts'],
    bundle: true, platform: 'browser', format: 'esm', outdir: 'workers', write: false });
  const assets = new Map(build.outputFiles.map(file => [`/${path.basename(file.path)}`, file.contents]));
  const server = http.createServer((request, response) => {
    if (request.method !== 'GET') { response.writeHead(405).end(); return; }
    if (request.url === '/') { response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Isolated language worker test</title>'); return; }
    const asset = assets.get(request.url);
    if (!asset) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }).end(asset);
  });
  let browser;
  const checks = [], external = [], errors = [];
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.route('**/*', route => {
      const request = route.request();
      if (new URL(request.url()).origin === origin && request.method() === 'GET') return route.continue();
      external.push({ method: request.method(), url: request.url() }); return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await page.evaluate(() => {
      window.runLanguageWorker = (name, payload) => new Promise((resolve, reject) => {
        const worker = new Worker(`/${name}.worker.js`, { type: 'module' });
        const timer = setTimeout(() => { worker.terminate(); reject(new Error('Worker test timed out')); }, 60000);
        const stop = () => { clearTimeout(timer); worker.terminate(); };
        worker.onerror = () => { stop(); reject(new Error('Worker failed')); };
        worker.onmessage = event => { stop(); resolve(event.data); };
        worker.postMessage(payload);
      });
    });
    const check = async (name, fn) => { await fn(); checks.push({ name, status: 'PASS' }); };
    let baseline;
    await check('Real browser worker exports the complete Sorani workbook', async () => {
      const result = await page.evaluate(async () => {
        const response = await window.runLanguageWorker('languageWorkbook', { locale: 'ckb' });
        if (response.status !== 'ready') throw new Error('Export rejected');
        window.fixtureWorkbook = response;
        const bytes = new Uint8Array(response.buffer), chunks = [];
        for (let i = 0; i < bytes.length; i += 8192) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
        return { filename: response.filename, base64: btoa(chunks.join('')) };
      });
      assert.match(result.filename, /^kurdlove-language-ckb-v3-[a-f0-9]{12}\.xlsx$/);
      baseline = Buffer.from(result.base64, 'base64');
      const book = new ExcelJS.Workbook(); await book.xlsx.load(baseline);
      assert.equal(book.getWorksheet('Guide').getCell('B2').value, 'kurdlove.translation-review.v3');
      assert.equal(book.getWorksheet('Translations').rowCount, 4341);
    });
    await check('Real import worker accepts its unchanged export', async () => {
      const result = await page.evaluate(() => window.runLanguageWorker('languageImport', { ...window.fixtureWorkbook, locale: 'ckb' }));
      assert.equal(result.status, 'ready'); assert.equal(result.review.valid, true); assert.equal(result.review.changes.length, 0);
    });
    const index = catalog.rows.findIndex(row => row.source === 'You passed on {{name}}') + 2;
    const changed = async value => {
      const book = new ExcelJS.Workbook(); await book.xlsx.load(baseline);
      book.getWorksheet('Translations').getCell(index, 2).value = value;
      return Buffer.from(await book.xlsx.writeBuffer()).toString('base64');
    };
    const review = base64 => page.evaluate(base64 => {
      const bytes = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0));
      return window.runLanguageWorker('languageImport', { buffer: bytes.buffer, filename: 'review.xlsx', locale: 'ckb' });
    }, base64);
    await check('Malformed template receives a row-specific issue and no valid proposal identity', async () => {
      const result = await review(await changed('{{{name}}}'));
      assert.equal(result.status, 'ready'); assert.equal(result.review.valid, false); assert.equal(result.review.fingerprint, '');
      assert.ok(result.review.issues.some(issue => issue.sheet === 'Translations' && issue.row === index));
    });
    await check('Valid exact Sorani text with preserved parameter remains a preview only', async () => {
      const value = '\u0633\u06b5\u0627\u0648 {{name}}\u200c';
      const result = await review(await changed(value));
      assert.equal(result.status, 'ready'); assert.equal(result.review.valid, true); assert.equal(result.review.changes.length, 1);
      assert.equal(result.review.changes[0].after, value); assert.match(result.review.fingerprint, /^[a-f0-9]{64}$/);
    });
    await check('Unsupported language and damaged file fail in the worker', async () => {
      const result = await page.evaluate(async () => [
        await window.runLanguageWorker('languageWorkbook', { locale: 'not-a-locale' }),
        await window.runLanguageWorker('languageImport', { buffer: new ArrayBuffer(22), filename: 'bad.xlsx', locale: 'ckb' }),
      ]);
      assert.ok(result.every(row => row.status === 'error'));
    });
    const profileSource = { format: 'kurdlove.profile-choice-source.v1',
      scope: { environment: 'local-fixture', project: 'browser-review', sourceLocale: 'en-US' }, capturedAt: '2026-10-07T00:00:00.000Z',
      groups: [{ id: '10000000-0000-4000-8000-000000000001', slug: 'occupation', label: 'Occupation', description: null, active: true, sort_order: 1 }],
      options: [{ id: '10000000-0000-4000-8000-000000000002', group_slug: 'occupation', value: 'engineer-code', label: 'Engineer', keywords: ['work', 'work'], active: true, sort_order: 1 }] };
    let profileBytes;
    await check('Profile-choice browser worker exports complete source-bound Sorani XLSX', async () => {
      const value = await page.evaluate(async source => {
        window.profileFixture = source;
        const response = await window.runLanguageWorker('profileChoiceWorkbook', { mode: 'export', source, locale: 'ckb-IQ' });
        if (response.status !== 'ready') throw Error('Profile export rejected');
        window.profileWorkbook = response;
        const bytes = new Uint8Array(response.buffer), chunks = [];
        for (let i = 0; i < bytes.length; i += 8192) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
        return { filename: response.filename, fields: response.fields, base64: btoa(chunks.join('')) };
      }, profileSource);
      assert.equal(value.fields, 4); assert.match(value.filename, /^kurdlove-profile-choices-ckb-IQ-v1-[a-f0-9]{12}\.xlsx$/);
      profileBytes = Buffer.from(value.base64, 'base64');
      const book = new ExcelJS.Workbook(); await book.xlsx.load(profileBytes);
      assert.equal(book.getWorksheet('Profile choices').getCell('B2').alignment.readingOrder, 'rtl');
      fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'browser-profile-export.xlsx'), profileBytes);
    });
    await check('Profile-choice import worker keeps blank fields explicitly missing with unchanged stored choices', async () => {
      const response = await page.evaluate(() => window.runLanguageWorker('profileChoiceWorkbook', {
        ...window.profileWorkbook, mode: 'review', source: window.profileFixture, locale: 'ckb-IQ' }));
      assert.equal(response.status, 'ready'); assert.equal(response.review.valid, true); assert.equal(response.review.preview.missing.length, 4);
      assert.deepEqual(response.review.preview.groups[0].options[0].selection, { valueMode: 'engineer-code', legacyLabelMode: 'Engineer' });
    });
    const changedProfile = async value => {
      const book = new ExcelJS.Workbook(); await book.xlsx.load(profileBytes);
      book.getWorksheet('Profile choices').getCell('B3').value = value;
      return Buffer.from(await book.xlsx.writeBuffer()).toString('base64');
    };
    const reviewProfile = base64 => page.evaluate(base64 => window.runLanguageWorker('profileChoiceWorkbook', {
      mode: 'review', source: window.profileFixture, buffer: Uint8Array.from(atob(base64), ch => ch.charCodeAt(0)).buffer,
      filename: 'profile-review.xlsx', locale: 'ckb-IQ' }), base64);
    await check('Profile-choice worker imports exact Sorani without replacing selection or approval', async () => {
      const text = '\u0626\u06d5\u0646\u062f\u0627\u0632\u06cc\u0627\u0631';
      const response = await reviewProfile(await changedProfile(text));
      assert.equal(response.status, 'ready'); assert.equal(response.review.valid, true);
      assert.equal(response.review.preview.groups[0].options[0].displayLabel, text);
      assert.equal(response.review.preview.groups[0].options[0].selection.legacyLabelMode, 'Engineer');
      assert.equal(response.review.preview.approval, 'not-granted'); assert.equal(response.review.preview.activation, 'not-requested');
    });
    await check('Profile-choice worker refuses formulas without echoing cell contents', async () => {
      const response = await reviewProfile(await changedProfile({ formula: '1+1', result: 2 }));
      assert.deepEqual(response, { status: 'error' });
    });
    await check('Profile-choice worker rejects changed source and wrong locale before accepting a proposal', async () => {
      const responses = await page.evaluate(async () => {
        const source = structuredClone(window.profileFixture); source.options[0].value = 'changed';
        return [await window.runLanguageWorker('profileChoiceWorkbook', { ...window.profileWorkbook, mode: 'review', source, locale: 'ckb-IQ' }),
          await window.runLanguageWorker('profileChoiceWorkbook', { ...window.profileWorkbook, mode: 'review', source: window.profileFixture, locale: 'en-US' })];
      });
      for (const response of responses) { assert.equal(response.status, 'ready'); assert.equal(response.review.valid, false); assert.equal(response.review.proposal, null); }
    });
    await check('Profile-choice worker rejects private source fields and unsupported request modes', async () => {
      const responses = await page.evaluate(async () => {
        const source = structuredClone(window.profileFixture); source.groups[0].metadata = { token: 'PRIVATE' };
        return [await window.runLanguageWorker('profileChoiceWorkbook', { mode: 'export', source, locale: 'ckb-IQ' }),
          await window.runLanguageWorker('profileChoiceWorkbook', { mode: 'save', source: window.profileFixture, locale: 'ckb-IQ' })];
      });
      assert.ok(responses.every(response => JSON.stringify(response) === '{"status":"error"}'));
    });
    const contentSource = { format: 'kurdlove.app-content-source.v1',
      scope: { environment: 'local-fixture', project: 'browser-review', sourceLocale: 'en-US' }, capturedAt: '2026-10-07T00:00:00.000Z',
      blocks: [{ id: '20000000-0000-4000-8000-000000000001', slug: 'block-1', area: 'settings-help', title: 'Services',
        body: 'Find providers in {{city}}.', cta_label: 'Open Safety Center', cta_target: '/settings-detail?section=safety-center',
        image_key: 'services', locale: 'en', active: true, sort_order: 1 }] };
    let contentBytes;
    await check('Content worker reads explicit JSON source without assuming live authority', async () => {
      const response = await page.evaluate(source => window.runLanguageWorker('appContentWorkbook', {
        mode: 'source', buffer: new TextEncoder().encode(JSON.stringify(source)).buffer, filename: 'source.json', locale: 'ckb-IQ' }), contentSource);
      assert.equal(response.status, 'ready'); assert.equal(response.mode, 'source'); assert.deepEqual(response.loaded.source, contentSource);
      assert.equal(response.loaded.catalog.rows.length, 3); assert.equal(response.loaded.catalog.sourceCompleteness, 'not-proven-by-snapshot');
    });
    await check('Content browser worker exports all three sheets with source identity and Sorani reading order', async () => {
      const value = await page.evaluate(async source => {
        window.contentFixture = source;
        const response = await window.runLanguageWorker('appContentWorkbook', { mode: 'export', source, locale: 'ckb-IQ' });
        if (response.status !== 'ready') throw Error('Content export rejected');
        window.contentWorkbook = response;
        const bytes = new Uint8Array(response.buffer), chunks = [];
        for (let i = 0; i < bytes.length; i += 8192) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
        return { filename: response.filename, fields: response.fields, base64: btoa(chunks.join('')) };
      }, contentSource);
      assert.equal(value.fields, 3); assert.match(value.filename, /^kurdlove-app-content-ckb-IQ-v1-[a-f0-9]{12}\.xlsx$/);
      contentBytes = Buffer.from(value.base64, 'base64');
      const book = new ExcelJS.Workbook(); await book.xlsx.load(contentBytes);
      assert.deepEqual(book.worksheets.map(sheet => sheet.name), ['Guide', 'Content text', 'Content source']);
      assert.equal(book.getWorksheet('Content text').getCell('B2').alignment.readingOrder, 'rtl');
      fs.writeFileSync(path.join(out, 'browser-content-export.xlsx'), contentBytes);
    });
    const changedContent = async change => {
      const book = new ExcelJS.Workbook(); await book.xlsx.load(contentBytes); change(book);
      return Buffer.from(await book.xlsx.writeBuffer()).toString('base64');
    };
    const reviewContent = base64 => page.evaluate(base64 => window.runLanguageWorker('appContentWorkbook', {
      mode: 'review', source: window.contentFixture, buffer: Uint8Array.from(atob(base64), ch => ch.charCodeAt(0)).buffer,
      filename: 'content-review.xlsx', locale: 'ckb-IQ' }), base64);
    await check('Content import worker preserves missing fields and original behavior in an unchanged export', async () => {
      const response = await reviewContent(contentBytes.toString('base64'));
      assert.equal(response.status, 'ready'); assert.equal(response.review.valid, true); assert.equal(response.review.preview.missing.length, 3);
      assert.equal(response.review.preview.blocks[0].behavior.actionLabel, 'Open Safety Center');
      assert.equal(response.review.preview.blocks[0].behavior.visualTitle, 'Services'); assert.equal(response.review.preview.runtimeReady, false);
    });
    await check('Content worker roundtrips Sorani, exact parameters and comments without action or source mutation', async () => {
      const text = '\u0626\u06d5\u0645 \u062e\u0632\u0645\u06d5\u062a\u06d5\u200c';
      const response = await reviewContent(await changedContent(book => {
        const sheet = book.getWorksheet('Content text'); sheet.getCell('B2').value = text;
        sheet.getCell('B3').value = text + ' {{city}}'; sheet.getCell('B4').value = text; sheet.getCell('C4').value = 'Pending review';
      }));
      assert.equal(response.status, 'ready'); assert.equal(response.review.valid, true); assert.equal(response.review.preview.missing.length, 0);
      assert.equal(response.review.preview.blocks[0].display.ctaLabel.display, text); assert.equal(response.review.comments[0].text, 'Pending review');
      assert.deepEqual(response.review.preview.blocks[0].source, contentSource.blocks[0]);
      assert.equal(response.review.preview.approval, 'not-granted'); assert.equal(response.review.preview.activation, 'not-requested');
    });
    await check('Content worker rejects machine-field edits and invalid parameters without a partial proposal', async () => {
      for (const change of [book => book.getWorksheet('Content source').getCell('G2').value = '"/other"',
        book => book.getWorksheet('Content text').getCell('B3').value = 'Missing variable']) {
        const response = await reviewContent(await changedContent(change));
        assert.equal(response.status, 'ready'); assert.equal(response.review.valid, false); assert.equal(response.review.proposal, null);
        assert.equal(response.review.preview, null); assert.equal(response.review.fingerprint, '');
      }
    });
    await check('Content worker rejects stale sources and target locale changes', async () => {
      const responses = await page.evaluate(async () => {
        const source = structuredClone(window.contentFixture); source.blocks[0].cta_target = '/changed';
        return [await window.runLanguageWorker('appContentWorkbook', { ...window.contentWorkbook, mode: 'review', source, locale: 'ckb-IQ' }),
          await window.runLanguageWorker('appContentWorkbook', { ...window.contentWorkbook, mode: 'review', source: window.contentFixture, locale: 'en-US' })];
      });
      for (const response of responses) { assert.equal(response.status, 'ready'); assert.equal(response.review.valid, false); assert.equal(response.review.proposal, null); }
    });
    await check('Content worker rejects formulas, private sources, malformed files and unsupported modes without echoing data', async () => {
      const response = await reviewContent(await changedContent(book => book.getWorksheet('Content text').getCell('B2').value = { formula: '1+1', result: 2 }));
      assert.deepEqual(response, { status: 'error' });
      const errors = await page.evaluate(async () => {
        const source = structuredClone(window.contentFixture); source.blocks[0].metadata = { token: 'PRIVATE' };
        return [await window.runLanguageWorker('appContentWorkbook', { mode: 'export', source, locale: 'ckb-IQ' }),
          await window.runLanguageWorker('appContentWorkbook', { mode: 'save', source: window.contentFixture, locale: 'ckb-IQ' }),
          await window.runLanguageWorker('appContentWorkbook', { mode: 'source', buffer: new Uint8Array([255]).buffer, filename: 'source.json', locale: 'ckb-IQ' }),
          await window.runLanguageWorker('appContentWorkbook', { mode: 'export', source: window.contentFixture, locale: 'ar' })];
      });
      assert.ok(errors.every(value => JSON.stringify(value) === '{"status":"error"}'));
    });
    await check('Content worker preserves CRLF and literal OOXML escape sequences in its own export/import roundtrip', async () => {
      const response = await page.evaluate(async () => {
        const source = structuredClone(window.contentFixture);
        source.blocks[0].body = 'First\r\nSecond <plain> _x0041_ _x005F_x0041_';
        const exported = await window.runLanguageWorker('appContentWorkbook', { mode: 'export', source, locale: 'ckb-IQ' });
        if (exported.status !== 'ready') throw Error('Literal content export rejected');
        return window.runLanguageWorker('appContentWorkbook', { ...exported, mode: 'review', source, locale: 'ckb-IQ' });
      });
      assert.equal(response.status, 'ready'); assert.equal(response.review.valid, true, JSON.stringify(response.review.issues));
      assert.equal(response.review.preview.blocks[0].display.body.display, 'First\r\nSecond <plain> _x0041_ _x005F_x0041_');
      assert.equal(response.review.preview.missing.length, 3);
    });
    await check('No remote requests, browser errors or browser storage were used', async () => {
      assert.deepEqual(external, []); assert.deepEqual(errors, []);
      assert.deepEqual(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length })), { local: 0, session: 0 });
    });
  } catch (error) {
    checks.push({ name: 'Browser worker execution', status: 'FAIL', detail: error.message });
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
  const report = { checkedAt: new Date().toISOString(), scope: 'Isolated headless Chromium workers; no admin, login, Supabase or physical-device test.',
    ok: checks.every(row => row.status === 'PASS'), checks, external, errors,
    bundles: [...assets].map(([file, bytes]) => ({ file, sha256: crypto.createHash('sha256').update(bytes).digest('hex') })) };
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'worker-results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
