const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const esbuild = require('esbuild');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const { fixture } = require('./admin-language-workflow-fixture.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
async function main() {
  const out = outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true });
  const f = await fixture(), checks = [], errors = [], external = [], layouts = [];
  let built;
  try { built = esbuild.buildSync({ stdin: { contents: `
    import React from 'react'; import { createRoot } from 'react-dom/client';
    import LanguageDraftPanel from './app/admin/LanguageDraftPanel';
    import { createLanguageAdminClient } from './app/admin/languageAdminClient';
    import styles from './app/admin/LanguageCenter.module.css';
    const config = ${JSON.stringify(f.config)}, proposal = ${JSON.stringify(f.proposal)};
    const client = createLanguageAdminClient(config, { journal: sessionStorage,
      session: async () => ({actorId: ${JSON.stringify(f.actor)}, token: ${JSON.stringify(f.token)}}),
      fetch: async (url, init) => { const value = await window.fixtureTransport({ url, headers: init.headers,
        body: typeof init.body === 'string' ? init.body : Array.from(init.body) });
        if(value.lost) throw new Error('Isolated lost response');
        return new Response(value.body, { status: value.status, headers: value.headers }); }
    });
    function App() {
      const [changed,setChanged] = React.useState(false);
      const value = changed ? {...proposal, fingerprint:'e'.repeat(64), changes:proposal.changes.map(c=>({...c,after:'Replaced fixture'}))} : proposal;
      return <section className={styles.root}><div className={styles.exportActions}><button onClick={()=>setChanged(v=>!v)}>Switch fixture proposal</button></div>
        <div className={styles.importReview}><LanguageDraftPanel key={value.fingerprint} proposal={value} client={client} reviewReady={true}/></div></section>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
    `, loader: 'tsx', resolveDir: path.resolve('apps/web') }, jsx: 'automatic', bundle: true, platform: 'browser', format: 'esm',
    outfile: 'preview/preview.js', external: ['/fonts/*'], write: false }); }
  catch (error) { await f.close(); throw error; }
  const assets = new Map(built.outputFiles.map(file => [`/${path.basename(file.path)}`, file.contents]));
  assets.set('/fonts/Rudaw-Regular.ttf', fs.readFileSync('apps/web/public/fonts/Rudaw-Regular.ttf'));
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Isolated language workflow acceptance</title><link rel="stylesheet" href="/preview.css"><style>*{box-sizing:border-box}body{margin:0;color:#202720;background:white;font:14px Arial,sans-serif}main{max-width:1180px;margin:auto;padding:16px}</style><main id="root"></main><script type="module" src="/preview.js"></script></html>';
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET') return res.writeHead(405).end();
    if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
    const body = assets.get(req.url); if (!body) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': req.url.endsWith('.css') ? 'text/css' : req.url.endsWith('.ttf') ? 'font/ttf' : 'text/javascript' }).end(body);
  });
  let browser, loseNext = false, held = null, releaseHeld;
  const check = async (name, run) => { try { await run(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; } };
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', reducedMotion: 'reduce', timezoneId: 'UTC' });
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin && route.request().method() === 'GET') return route.continue();
      external.push(route.request().url()); return route.abort();
    });
    await context.exposeBinding('fixtureTransport', async (_, input) => {
      const response = await f.dispatch(input.url, { method: 'POST', headers: input.headers, body: Array.isArray(input.body) ? new Uint8Array(input.body) : input.body });
      const value = { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
      if (held && input.url === f.config.readUrl) { const wait = held; held = null; await wait; }
      if (loseNext && input.url === f.config.writeUrl) { loseNext = false; return { lost: true }; }
      return value;
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000);
    const button = name => page.getByRole('button', { name, exact: true });
    const waitStatus = text => page.getByRole('status').filter({ hasText: text }).waitFor();
    await page.goto(origin); let draftId;
    await check('Browser saves and submits exact workbook using actual client, gateway and SQL revisions', async () => {
      await button('Save as new draft').click(); await waitStatus('Current revision loaded');
      draftId = (await f.sql('select id from language_private.drafts'))[0].id;
      await page.getByText('draft / 1 cells', { exact: true }).waitFor();
      await button('Submit for review').click(); await page.getByText('submitted / 1 cells', { exact: true }).waitFor();
      assert.equal(await button('Record on server').isDisabled(), true); assert.equal(await button('Approve draft').isDisabled(), true);
    });
    await check('Review form binds file and review time; upload and server record are separate actions', async () => {
      await page.getByLabel('Review document', { exact: true }).setInputFiles({ name: 'review.txt', mimeType: 'text/plain', buffer: Buffer.from('OPAQUE BROWSER REVIEW') });
      await waitStatus('Document identified locally');
      await page.getByLabel('Reviewer name', { exact: true }).fill('Browser fixture reviewer');
      await page.getByLabel('Review completed (local time)', { exact: true }).fill('2026-01-01T10:00');
      for (const label of ['Language, spelling and grammar reviewed', 'All affected contexts and screen layouts reviewed', 'Sensitive wording and specialist requirements reviewed']) await page.getByRole('checkbox', { name: label }).check();
      await button('Prepare review record').click(); await page.getByRole('alert').filter({ hasText: 'predates' }).waitFor();
      assert.equal(await button('Upload bound document').isDisabled(), true);
      await page.waitForTimeout(1100);
      await page.getByLabel('Review completed (local time)', { exact: true }).fill(new Date().toISOString().slice(0, 19).replace(/:00$/, ''));
      await button('Prepare review record').click(); await button('Upload bound document').click();
      await waitStatus('Current revision loaded');
      assert.equal((await f.sql('select revision::int from language_private.drafts where id=$1', [draftId]))[0].revision, 2);
      await button('Record on server').click(); await page.getByText('A recorded review is loaded for the selected revision.', { exact: true }).waitFor();
      assert.equal((await f.sql('select revision::int from language_private.drafts where id=$1', [draftId]))[0].revision, 3);
    });
    await check('Approval requires server proof and cannot change selected language version', async () => {
      await button('Approve draft').click(); await page.getByText('approved / 1 cells', { exact: true }).waitFor();
      assert.equal((await f.create().state()).sequence, 0);
      await button('Revision history').click(); await page.getByText(/r4 \/ approved/).waitFor();
      assert.equal(await page.locator('ol li').count(), 4);
    });
    await check('Responsive workflow has no horizontal overflow and keeps 44px targets at 1440/390/320', async () => {
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 950 });
        const layout = await page.evaluate(() => ({ width: innerWidth, documentWidth: document.documentElement.scrollWidth,
          small: [...document.querySelectorAll('button,select,input:not([type=hidden]):not([type=file]):not([type=checkbox])')]
            .filter(el => el.getBoundingClientRect().width && el.getBoundingClientRect().height < 44).map(el => el.textContent || el.type) }));
        layouts.push(layout); assert.ok(layout.documentWidth <= width); assert.deepEqual(layout.small, []);
        await page.screenshot({ path: path.join(out, `workflow-${width}.png`), fullPage: true });
      }
    });
    await check('Activation needs reason and second confirmation; cancel and bundled fallback behave independently', async () => {
      assert.equal(await button('Activate reviewed revision').isDisabled(), true);
      await page.getByLabel('Reason for version change', { exact: true }).fill('Isolated UI acceptance');
      await button('Activate reviewed revision').click(); await button('Cancel').click(); assert.equal((await f.create().state()).sequence, 0);
      await button('Activate reviewed revision').click(); await button('Confirm version change').click(); await waitStatus('Release request confirmed');
      assert.equal((await f.create().state()).sequence, 1);
      await button('Use bundled language').click(); await button('Confirm version change').click(); await page.getByText(/Current sequence: 2/).waitFor();
      assert.equal((await f.create().state()).release.active, null);
    });
    await check('Lost browser receipt survives reload and retries original request, not a new revision', async () => {
      await button('Switch fixture proposal').click(); loseNext = true;
      await button('Save as new draft').click(); await page.getByRole('alert').filter({ hasText: 'unconfirmed' }).waitFor();
      assert.equal(await button('Save as new draft').isDisabled(), true);
      const count = (await f.sql('select count(*)::int n from language_private.drafts'))[0].n;
      await page.reload(); await button('Load saved drafts').click(); await button('Retry saved request').waitFor();
      await button('Retry saved request').click(); await waitStatus('No duplicate action');
      assert.equal((await f.sql('select count(*)::int n from language_private.drafts'))[0].n, count);
      await page.getByRole('alert').filter({ hasText: 'does not match' }).waitFor();
      assert.equal(await button('Submit for review').isDisabled(), true);
    });
    await check('Saved selection restores current proof; late response cannot populate replacement proposal', async () => {
      await button('Load saved drafts').click(); await waitStatus('Saved drafts loaded');
      await page.getByLabel('Saved draft', { exact: true }).selectOption(draftId);
      await page.getByText('approved / 1 cells', { exact: true }).waitFor();
      held = new Promise(resolve => { releaseHeld = resolve; });
      await button('Refresh revision').click(); await button('Switch fixture proposal').click(); releaseHeld();
      await page.getByRole('heading', { name: 'Saved drafts', exact: true }).waitFor();
      await page.waitForTimeout(250);
      assert.equal(await page.getByText('approved / 1 cells', { exact: true }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Approve draft', exact: true }).isDisabled(), true);
    });
    await check('Browser workflow never contacts external services, creates an Auth account or emits errors', async () => {
      assert.deepEqual(external, []); assert.deepEqual(errors, []);
      assert.equal((await f.sql('select count(*)::int n from public.profiles'))[0].n, 1);
    });
  } finally {
    releaseHeld?.(); await browser?.close(); await new Promise(resolve => server.close(resolve)); await f.close();
    const report = { checkedAt: new Date().toISOString(), ok: checks.length === 8 && checks.every(c => c.status === 'PASS'),
      scope: 'Actual UI/client/gateways/SQL with a private Playwright transport and in-memory PGlite. No real Auth, CORS/deployment or live acceptance.', checks, layouts, errors, external };
    fs.writeFileSync(path.join(out, 'browser-results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
