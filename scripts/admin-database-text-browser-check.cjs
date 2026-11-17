const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const esbuild = require('esbuild'), ExcelJS = require('../apps/web/node_modules/exceljs');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const { fixture, load, sha, id } = require('./admin-language-workflow-fixture.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const sorani = '\u0626\u06d5\u0646\u062f\u0627\u0632\u06cc\u0627\u0631';

async function main() {
  const args = process.argv.slice(2);
  const out = outputPath(args.length ? args : ['--out', `tmp/c02-database-text-ui-${Date.now()}`]); fs.mkdirSync(out, { recursive: true });
  const f = await fixture(), checks = [], errors = [], external = [], layouts = [];
  let browser, server, fatal = null, lose = false, denyRead = false, held = null, releaseHeld;
  const scope = { environment: 'local-fixture', project: 'isolated-database-ui', sourceLocale: 'en-US' }, capturedAt = '2026-10-07T00:00:00.000Z';
  const sources = {
    profileChoices: { format: 'kurdlove.profile-choice-source.v1', scope, capturedAt,
      groups: [{ id: id(101), slug: 'occupation', label: 'Occupation', description: 'Work and study', active: true, sort_order: 0 }],
      options: [{ id: id(102), group_slug: 'occupation', value: 'engineer', label: 'Engineer', keywords: ['Engineering'], active: true, sort_order: 0 }] },
    appContent: { format: 'kurdlove.app-content-source.v1', scope, capturedAt,
      blocks: [{ id: id(103), slug: 'settings-help', area: 'settings', title: 'Help', body: 'Ask {name}.', cta_label: 'Contact support',
        cta_target: 'javascript:NOT_EXECUTED', image_key: 'https://fixture.invalid/NOT_LOADED', locale: 'en', active: true, sort_order: 0 }] },
  };
  const check = async (name, run) => { try { await run(); checks.push({ name, status: 'PASS' }); console.log('PASS', name); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; } };
  try {
    const priorBase = { ...f.config.base };
    const binding = await load('packages/shared/src/databaseTextDraft.ts').createDatabaseTextDraftBinding(sources, priorBase);
    const previous = (await f.sql('select entries from language_private.catalog_versions'))[0].entries;
    for (const entry of Object.values(previous)) entry.sourceHash = sha(entry.source);
    const catalog = binding.composeCatalog({ base: priorBase, entries: previous });
    await f.sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
      [id(11), binding.base.locale, binding.base.catalogHash, binding.base.mappingHash, JSON.stringify(catalog.entries)]);
    await f.sql('update language_private.registry set catalog_id=$1 where locale=$2', [id(11), binding.base.locale]);
    f.config.base = binding.base; f.config.releaseEnabled = false;
    const build = esbuild.buildSync({ stdin: { contents: `
      import React from 'react'; import {createRoot} from 'react-dom/client';
      import DatabaseTextReviews from './app/admin/DatabaseTextReviews';
      import {createLanguageAdminClient} from './app/admin/languageAdminClient';
      import styles from './app/admin/LanguageCenter.module.css';
      const config=${JSON.stringify(f.config)}, priorBase=${JSON.stringify(priorBase)};
      const client=createLanguageAdminClient(config,{journal:sessionStorage,session:async()=>({actorId:${JSON.stringify(f.actor)},token:${JSON.stringify(f.token)}}),
        fetch:async(url,init)=>{const r=await window.fixtureTransport({url,headers:init.headers,body:init.body});if(r.lost)throw Error('Lost isolated receipt');return new Response(r.body,{status:r.status,headers:r.headers});}});
      const connection={client,priorBase};
      function App(){const [locale,setLocale]=React.useState('ckb'),[enabled,setEnabled]=React.useState(false);
        return <section className={styles.root}><div className={styles.exportActions}><button onClick={()=>setEnabled(v=>!v)}>Toggle fixture connection</button>
          <button onClick={()=>setLocale(v=>v==='ckb'?'en':'ckb')}>Change fixture language</button></div>
          <DatabaseTextReviews locale={locale} connection={enabled?connection:null}/></section>;}
      createRoot(document.getElementById('root')).render(<App/>);
    `, loader: 'tsx', resolveDir: path.resolve('apps/web') }, bundle: true, jsx: 'automatic', platform: 'browser', format: 'esm', outfile: 'preview/preview.js', external: ['/fonts/*'], write: false });
    const assets = new Map(build.outputFiles.map(file => ['/' + path.basename(file.path), file.contents]));
    const workers = esbuild.buildSync({ entryPoints: ['apps/web/app/admin/profileChoiceWorkbook.worker.ts', 'apps/web/app/admin/appContentWorkbook.worker.ts'],
      bundle: true, platform: 'browser', format: 'iife', outdir: 'preview/workers', write: false });
    for (const file of workers.outputFiles) assets.set('/' + path.basename(file.path).replace(/\.js$/, '.ts'), file.contents);
    assets.set('/fonts/Rudaw-Regular.ttf', fs.readFileSync('apps/web/public/fonts/Rudaw-Regular.ttf'));
    const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Isolated database translation UI</title><link rel="stylesheet" href="/preview.css"><style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#202720;font:14px Arial,sans-serif}main{max-width:1180px;margin:auto;padding:16px}button,input,select{font:inherit}</style><main id="root"></main><script type="module" src="/preview.js"></script></html>';
    server = http.createServer((req, res) => {
      if (req.method !== 'GET') return res.writeHead(405).end();
      if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
      const bytes = assets.get(req.url); if (!bytes) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': req.url.endsWith('.css') ? 'text/css' : req.url.endsWith('.ttf') ? 'font/ttf' : 'text/javascript' }).end(bytes);
    });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin && route.request().method() === 'GET') return route.continue();
      external.push(route.request().url()); return route.abort();
    });
    await context.exposeBinding('fixtureTransport', async (_, input) => {
      const headers = denyRead && input.url === f.config.readUrl ? { ...input.headers, Authorization: 'Bearer wrong-fixture' } : input.headers;
      const response = await f.dispatch(input.url, { method: 'POST', headers, body: input.body });
      const value = { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
      if (held && input.url === f.config.readUrl) { const wait = held; held = null; await wait; }
      if (lose && input.url === f.config.writeUrl) { lose = false; return { lost: true }; }
      return value;
    });
    const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
    const panel = kind => page.getByRole('region', { name: kind === 'profile' ? 'Profile choice translations' : 'App content translations', exact: true });
    const controls = kind => page.getByRole('region', { name: kind === 'profile' ? 'profile-choice saved drafts' : 'app-content saved drafts', exact: true });
    const btn = (kind, name) => controls(kind).getByRole('button', { name, exact: true });
    const status = (kind, text) => text === 'Showing saved draft text'
      ? controls(kind).getByRole('status').filter({ hasText: 'Saved revision loaded' }).waitFor()
      : panel(kind).getByRole('status').filter({ hasText: text }).waitFor();
    async function source(kind, value = sources[kind === 'profile' ? 'profileChoices' : 'appContent']) {
      await page.getByLabel(kind === 'profile' ? 'Profile-choice source snapshot' : 'App-content source snapshot', { exact: true })
        .setInputFiles({ name: 'source.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) });
      await status(kind, 'source fields loaded');
    }
    async function both() { await source('profile'); await source('content'); }
    async function workbook(kind, text) {
      const waiting = page.waitForEvent('download');
      await panel(kind).getByRole('button', { name: kind === 'profile' ? 'Export profile Excel' : 'Export content Excel', exact: true }).click();
      const download = await waiting, book = new ExcelJS.Workbook(); await book.xlsx.load(fs.readFileSync(await download.path()));
      const sheet = book.getWorksheet(kind === 'profile' ? 'Profile choices' : 'Content text');
      if (text !== null) { sheet.getCell('B2').value = text; sheet.getCell('C2').value = 'Translator comment'; }
      return Buffer.from(await book.xlsx.writeBuffer());
    }
    async function importBook(kind, bytes) {
      await page.getByLabel(kind === 'profile' ? 'Profile-choice translation workbook' : 'App-content translation workbook', { exact: true })
        .setInputFiles({ name: 'translations.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: bytes });
      await status(kind, 'proposed translations');
    }
    async function choose(kind, draftId) {
      await btn(kind, 'Load saved drafts').click(); await status(kind, 'Matching saved drafts loaded');
      await controls(kind).getByRole('combobox').selectOption(draftId); await status(kind, 'Showing saved draft text');
    }
    await page.goto(origin); let profileBook, contentBook, draftId;
    await check('Default UI never reads remotely and keeps source draft writes disabled', async () => {
      await both(); assert.equal(f.requests.length, 0);
      assert.equal(await btn('profile', 'Load saved drafts').isDisabled(), true);
      assert.equal(await btn('content', 'Save as new draft').isDisabled(), true);
      assert.equal(await page.getByRole('button', { name: /approve|activate|publish/i }).count(), 0);
    });
    await check('Both source files bind the explicitly injected client; single-source mismatch cannot save', async () => {
      await page.getByRole('button', { name: 'Toggle fixture connection' }).click();
      await btn('profile', 'Load saved drafts').waitFor();
      await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(b => b.textContent === 'Load saved drafts').disabled);
      await page.getByRole('button', { name: 'Clear app-content source', exact: true }).click();
      assert.equal(await btn('profile', 'Load saved drafts').isDisabled(), true);
      await source('content');
    });
    await check('Existing Excel import saves exact Sorani/comments through actual client, gateways and SQL', async () => {
      profileBook = await workbook('profile', sorani); await importBook('profile', profileBook);
      await btn('profile', 'Save as new draft').click(); await status('profile', 'Showing saved draft text');
      draftId = (await f.sql('select id from language_private.drafts'))[0].id;
      const cells = (await f.sql('select cells from language_private.revisions where draft_id=$1', [draftId]))[0].cells;
      assert.ok(Object.values(cells).includes(sorani));
      assert.equal(await btn('profile', 'Save proposal changes').isDisabled(), true);
      await panel('profile').locator('[data-profile-choice-id]').filter({ hasText: sorani }).first().waitFor();
    });
    await check('An empty checked workbook cannot create or overwrite a draft', async () => {
      await importBook('profile', await workbook('profile', null));
      assert.equal(await btn('profile', 'Save as new draft').isDisabled(), true);
      assert.equal(await btn('profile', 'Save proposal changes').isDisabled(), true);
    });
    await check('Import after reopen proposes a patch and retains selected revision for edit', async () => {
      profileBook = await workbook('profile', sorani + ' changed'); await importBook('profile', profileBook);
      await btn('profile', 'Save proposal changes').click(); await status('profile', 'Showing saved draft text');
      assert.equal(Number((await f.sql('select max(revision) as revision from language_private.revisions where draft_id=$1', [draftId]))[0].revision), 2);
    });
    await check('Second domain reopens the same catalog-bound draft and preserves first-domain cells on edit', async () => {
      await choose('content', draftId); contentBook = await workbook('content', sorani + ' content'); await importBook('content', contentBook);
      await btn('content', 'Save proposal changes').click(); await status('content', 'Showing saved draft text');
      await btn('profile', 'Refresh revision').click(); await status('profile', 'Showing saved draft text');
      await btn('profile', 'Revision history').click(); await controls('profile').getByText(/r3 \/ draft/).waitFor();
      assert.equal(await controls('profile').locator('ol li').count(), 3);
    });
    await check('Saved text and comments reopen after browser reload without the original workbook', async () => {
      await page.reload(); await page.getByRole('button', { name: 'Toggle fixture connection' }).click(); await both();
      await choose('profile', draftId); await panel('profile').getByText(sorani + ' changed', { exact: true }).waitFor();
      await panel('profile').getByText('Translator comment', { exact: true }).last().waitFor();
      await choose('content', draftId); await panel('content').getByText(sorani + ' content', { exact: true }).waitFor();
    });
    await check('History reads are paginated and append older revisions without replacing current text', async () => {
      const client = f.create(), row = binding.mappings.find(row => row.kind === 'profile-choice');
      for (let revision = 3; revision < 24; revision++) await client.write({ operation: 'edit', base: binding.base, draftId, expectedRevision: revision,
        changes: [{ id: row.id, field: 'comment', value: `Revision fixture ${revision}` }] });
      client.close();
      await btn('profile', 'Refresh revision').click(); await status('profile', 'Showing saved draft text');
      await btn('profile', 'Revision history').click(); await controls('profile').getByText(/r24 \/ draft/).waitFor();
      assert.equal(await controls('profile').locator('ol li').count(), 20);
      await btn('profile', 'Earlier revisions').click(); await controls('profile').getByText(/r1 \/ draft/).waitFor();
      assert.equal(await controls('profile').locator('ol li').count(), 24);
      await panel('profile').getByText(sorani + ' changed', { exact: true }).waitFor();
    });
    await check('Denied read shows a recoverable error and never performs a write', async () => {
      const writes = f.requests.filter(row => row.url === f.config.writeUrl).length;
      denyRead = true; await btn('profile', 'Load saved drafts').click(); await status('profile', 'Sign in again');
      denyRead = false; await btn('profile', 'Load saved drafts').click(); await status('profile', 'Matching saved drafts loaded');
      assert.equal(f.requests.filter(row => row.url === f.config.writeUrl).length, writes);
    });
    await check('Lost receipt blocks new writes and retries the original ID after reload without duplicates', async () => {
      await importBook('profile', profileBook); lose = true;
      await btn('profile', 'Save as new draft').click(); await controls('profile').getByRole('alert').waitFor();
      assert.equal(await btn('profile', 'Save as new draft').isDisabled(), true);
      const before = Number((await f.sql('select count(*) as count from language_private.drafts'))[0].count);
      await page.reload(); await page.getByRole('button', { name: 'Toggle fixture connection' }).click(); await both();
      await btn('profile', 'Load saved drafts').click(); await status('profile', 'Matching saved drafts loaded');
      await btn('profile', 'Retry saved request').click(); await status('profile', 'Showing saved draft text');
      assert.equal(Number((await f.sql('select count(*) as count from language_private.drafts'))[0].count), before);
    });
    await check('Source replacement while a read is delayed cannot restore old text or draft selection', async () => {
      held = new Promise(resolve => { releaseHeld = resolve; });
      await btn('profile', 'Refresh revision').click();
      await page.getByRole('button', { name: 'Clear profile-choice source', exact: true }).click();
      releaseHeld(); await source('profile', { ...sources.profileChoices, groups: sources.profileChoices.groups.map(row => ({ ...row, label: 'Changed source' })) });
      assert.equal(await btn('profile', 'Load saved drafts').isDisabled(), true);
      assert.equal(await panel('profile').getByText(sorani + ' changed', { exact: true }).count(), 0);
      await source('profile'); await choose('profile', draftId);
    });
    await check('Responsive controls retain 44px targets and Sorani direction at 320, 390 and 1440 pixels', async () => {
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 950 });
        await page.evaluate(() => document.fonts.ready);
        const result = await page.evaluate(() => ({ width: innerWidth, documentWidth: document.documentElement.scrollWidth,
          small: [...document.querySelectorAll('button,select')].filter(e => e.getClientRects().length && (e.getBoundingClientRect().height < 43 || e.getBoundingClientRect().width < 43)).map(e => e.textContent) }));
        layouts.push(result); assert.equal(result.documentWidth, width); assert.deepEqual(result.small, []);
        const text = panel('profile').getByText(sorani + ' changed', { exact: true }); assert.equal(await text.getAttribute('dir'), 'rtl');
        await page.screenshot({ path: path.join(out, `drafts-${width}.png`), fullPage: true });
      }
    });
    await check('Language change discards both source snapshots and saved previews', async () => {
      await page.getByRole('button', { name: 'Change fixture language' }).click();
      assert.equal(await page.locator('[data-profile-choice-id], [data-app-content-id]').count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Refresh revision', exact: true }).count(), 0);
    });
    await check('No approval/release requests, external requests, Auth creation or browser errors occur', async () => {
      assert.deepEqual(errors, []); assert.deepEqual(external, []);
      assert.ok(f.requests.every(request => [f.config.readUrl, f.config.writeUrl].includes(request.url)));
      assert.ok(f.requests.filter(request => request.url === f.config.writeUrl).every(request => ['create', 'edit'].includes(request.body.operation)));
      assert.equal(Number((await f.sql('select count(*) as count from public.profiles'))[0].count), 1);
    });
  } catch (error) { fatal = error.message; console.error(error); process.exitCode = 1; }
  finally {
    releaseHeld?.(); if (browser) await browser.close(); if (server) await new Promise(resolve => server.close(resolve)); await f.close();
    fs.writeFileSync(path.join(out, 'browser-results.json'), JSON.stringify({ checkedAt: new Date().toISOString(), ok: !fatal && checks.every(row => row.status === 'PASS'), checks, fatal, errors, external, layouts,
      boundary: 'Actual existing preview/workers plus new draft controls, client and SQL in local fixtures only. No live source, Auth, deployment, database activation, human review or physical acceptance.' }, null, 2) + '\n');
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
