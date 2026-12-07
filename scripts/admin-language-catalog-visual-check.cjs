const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
const exportMapping = require('../apps/web/app/admin/language-export.generated.json');
const origin = process.env.ADMIN_LOCAL_UI_URL || 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)) throw new Error('Local preview only');
const output = path.resolve(process.env.ADMIN_LANGUAGE_UI_OUTPUT || 'docs/verification/c02-language-catalog-2026-10-04');
const testExport = process.env.ADMIN_LANGUAGE_EXPORT_CHECK === '1';
const testImport = process.env.ADMIN_LANGUAGE_IMPORT_CHECK === '1';
const project = 'jajzwkfwuoxkvisvznet', userId = '10000000-0000-4000-8000-000000000001';
const profile = { user_id: userId, id: userId, display_name: 'Local UI fixture', role: 'super_admin', status: 'active', is_synthetic_user: false, deleted_at: null };
const readRpcs = new Set(['admin_profiles', 'admin_push_delivery_health_rows', 'synthetic_user_readiness_search', 'beta_launch_status', 'admin_human_launch_profile_summary', 'admin_synthetic_photo_pool_status', 'admin_real_tester_launch_requirements'].map(name => `/rest/v1/rpc/${name}`));

async function main() {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = [], writes = [], results = [], fontResponses = [];
  let page;
  try {
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') return route.continue();
      if (url.hostname !== `${project}.supabase.co`) return route.abort();
      let payload = [];
      if (url.pathname === '/auth/v1/user') payload = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.invalid', factors: [] };
      else if (url.pathname === '/rest/v1/rpc/admin_profiles') payload = request.postDataJSON()?.target_user_id ? profile : [profile];
      else if (url.pathname === '/rest/v1/profiles') payload = [profile];
      else if (url.pathname.startsWith('/functions/')) payload = { data: [], ok: true };
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method()) && !readRpcs.has(url.pathname)) writes.push({ method: request.method(), path: url.pathname });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
    });
    const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: userId, aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3600, aud: 'authenticated' })).toString('base64url')}.${Buffer.from('invalid-fixture-signature').toString('base64url')}`;
    await context.addInitScript(({ project, token, userId }) => {
      sessionStorage.setItem(`sb-${project}-auth-token`, JSON.stringify({ access_token: token, refresh_token: 'invalid-fixture-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: userId, email: 'fixture@example.invalid', factors: [] } }));
      window.fixtureWorkerStarted = 0; window.fixtureWorkerStopped = 0;
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        constructor(...args) {
          if (window.fixtureWorkerDenied) throw new Error('Fixture worker denied');
          super(...args); window.fixtureWorkerStarted += 1;
        }
        terminate() { window.fixtureWorkerStopped += 1; super.terminate(); }
      };
      const originalTimeout = window.setTimeout;
      window.setTimeout = function(callback, delay, ...args) { return originalTimeout(callback, window.fixtureFastExportTimeout && delay === 60000 ? 10 : delay, ...args); };
    }, { project, token, userId });
    page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.url().endsWith('/fonts/Rudaw-Regular.ttf')) fontResponses.push(response.status()); });
    await page.goto(`${origin}/admin`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    const nav = page.getByRole('navigation', { name: 'Admin sections' });
    await nav.waitFor({ timeout: 60000 });
    await nav.getByRole('button', { name: /^Master Data/ }).click();
    const recordsTab = page.getByRole('tab', { name: 'Product records', exact: true });
    const languageTab = page.getByRole('tab', { name: 'Languages', exact: true });
    assert.equal(await recordsTab.getAttribute('aria-selected'), 'true');
    assert.equal(await page.getByRole('region', { name: 'Language center' }).count(), 0);
    const editor = page.getByRole('textbox', { name: /JSON editor/ });
    await editor.fill('{"label":"Unsaved local fixture"}');
    await languageTab.click();
    const center = page.getByRole('region', { name: 'Language center' });
    await center.waitFor();
    const rows = center.locator('[data-language-id]');
    const search = center.getByRole('searchbox', { name: 'Search language catalog' });
    const select = center.getByRole('combobox', { name: 'Catalog source' });
    const preview = center.getByRole('combobox', { name: 'Preview language' });
    assert.equal(await preview.locator('option').count(), 2);
    await center.getByText('ckb-IQ / RTL', { exact: true }).waitFor();
    assert.equal(await rows.count(), 30);
    assert.ok((await center.innerText()).includes(`${catalog.rows.length} / ${catalog.rows.length} exact entries`));
    await center.getByRole('button', { name: 'Next catalog page' }).click();
    await center.getByText(`Page 2 / ${Math.ceil(catalog.rows.length / 30)}`, { exact: true }).waitFor();
    await center.getByRole('button', { name: 'Previous catalog page' }).click();
    assert.equal(await center.getByRole('button', { name: 'Previous catalog page' }).isDisabled(), true);
    const fixture = catalog.rows.find(row => row.source === 'Community language tools');
    for (const query of [fixture.source, fixture.translation, fixture.id]) {
      await search.fill(query);
      await center.locator(`[data-language-id="${fixture.id}"]`).waitFor();
    }
    await rows.first().locator('summary').click();
    await rows.first().getByText(fixture.sourceHash, { exact: true }).waitFor();
    const sorani = rows.first().locator('p[lang="ckb"]');
    assert.equal(await sorani.getAttribute('dir'), 'rtl');
    assert.equal(await sorani.innerText(), fixture.translation);
    assert.match(await sorani.evaluate(node => getComputedStyle(node).fontFamily), /AdminSoraniCatalog/);
    await page.evaluate(() => document.fonts.load('16px AdminSoraniCatalog'));
    assert.equal(await page.evaluate(() => document.fonts.check('16px AdminSoraniCatalog')), true);
    assert.ok(fontResponses.includes(200), 'Actual font asset is served');
    await preview.selectOption('en');
    await center.getByText('en-US / LTR', { exact: true }).waitFor();
    assert.equal(await rows.first().locator('p[lang="en"][dir="ltr"]').count(), 2);
    await preview.selectOption('ckb');
    await select.selectOption('legacy');
    await search.fill('');
    assert.ok((await center.innerText()).includes(`${catalog.rows.filter(row => row.origin === 'legacy').length} / ${catalog.rows.length} exact entries`));
    await select.selectOption('all');
    await search.fill('NoSuchFixtureTranslation885');
    await center.getByText('No catalog entries match these filters.').waitFor();
    assert.equal(await rows.count(), 0);
    assert.equal(await center.getByRole('button', { name: 'Next catalog page' }).isDisabled(), true);
    await search.fill(fixture.source);
    await languageTab.focus(); await page.keyboard.press('ArrowLeft');
    assert.equal(await recordsTab.getAttribute('aria-selected'), 'true');
    assert.equal(await editor.inputValue(), '{"label":"Unsaved local fixture"}');
    await page.keyboard.press('End');
    assert.equal(await languageTab.getAttribute('aria-selected'), 'true');
    assert.equal(await search.inputValue(), fixture.source);
    await center.locator('summary').filter({ hasText: 'Recorded app coverage and scope' }).click();
    await center.getByText(`${catalog.recordedCoverage.activeUserVisibleSources} user-facing sources`, { exact: false }).waitFor();
    assert.ok((await center.innerText()).includes('Dynamic expressions are code-driven'));
    await center.locator('summary').filter({ hasText: 'Recorded app coverage and scope' }).click();
    await search.fill('');
    if (testExport) {
      const ExcelJS = require('../apps/web/node_modules/exceljs');
      const exportButton = center.getByRole('button', { name: 'Export Excel', exact: true });
      await search.fill('NoSuchFixtureTranslation885');
      const downloadPromise = page.waitForEvent('download', { timeout: 60000 });
      await exportButton.click();
      await search.fill('Community');
      const download = await downloadPromise;
      const downloadPath = path.join(output, download.suggestedFilename());
      await download.saveAs(downloadPath);
      const workbook = new ExcelJS.Workbook(); await workbook.xlsx.readFile(downloadPath);
      assert.equal(workbook.getWorksheet('Translations').rowCount, catalog.rows.length + 1, 'Filters never truncate export');
      assert.equal(workbook.getWorksheet('Translations').getCell('B2').value, catalog.rows[0].translation);
      assert.equal(workbook.getWorksheet('Contexts').rowCount, exportMapping.contexts.length + 1);
      await center.getByText(/Download requested for ckb/).waitFor();
      await page.evaluate(() => { window.fixtureWorkerDenied = true; });
      await exportButton.click(); await center.getByText(/Could not prepare the workbook/).waitFor();
      assert.equal(await exportButton.isEnabled(), true);
      await page.evaluate(() => { window.fixtureWorkerDenied = false; window.fixtureFastExportTimeout = true; });
      await exportButton.click(); await center.getByText(/Could not prepare the workbook/).waitFor();
      await page.evaluate(() => { window.fixtureFastExportTimeout = false; });
      await exportButton.click(); await center.getByRole('button', { name: 'Cancel workbook export' }).click();
      await center.getByText('Export cancelled. Nothing was changed.').waitFor();
      assert.equal(await exportButton.isEnabled(), true);
      await exportButton.click(); await preview.selectOption('en');
      assert.equal(await center.getByRole('button', { name: 'Cancel workbook export' }).count(), 0, 'Locale switch terminates old export');
      const englishPromise = page.waitForEvent('download', { timeout: 60000 });
      await exportButton.click();
      const english = await englishPromise;
      assert.match(english.suggestedFilename(), /language-en-/);
      const englishWorkbook = new ExcelJS.Workbook(); await englishWorkbook.xlsx.readFile(await english.path());
      assert.equal(englishWorkbook.getWorksheet('Translations').getCell('B2').value, catalog.rows[0].source);
      assert.equal(await page.evaluate(() => window.fixtureWorkerStarted - window.fixtureWorkerStopped), 0, 'No workers leak');
      await preview.selectOption('ckb'); await search.fill('');
    }
    if (testImport) {
      const panel = center.getByRole('region', { name: 'Workbook review', exact: true });
      const input = panel.getByLabel('Translation workbook');
      const fixtures = path.resolve('docs/verification/c02-language-import-preview-2026-10-04');
      const choose = name => input.setInputFiles(path.join(fixtures, name));
      await choose('fixture-proposal.xlsx');
      await panel.getByText('27 proposed cell changes. Preview only; nothing is saved.', { exact: true }).waitFor({ timeout: 60000 });
      assert.equal(await panel.locator('article').count(), 20);
      assert.equal(await panel.locator('p[lang="ckb"][dir="rtl"]').count(), 2);
      await panel.getByRole('button', { name: 'Next workbook changes' }).click();
      assert.equal(await panel.locator('article').count(), 7);
      await panel.getByRole('button', { name: 'Previous workbook changes' }).click();
      const fingerprint = await panel.getByText(/^Proposal fingerprint:/).innerText();
      await choose('fixture-stale.xlsx');
      await panel.getByText(/validation issues\. This workbook cannot be imported/).waitFor({ timeout: 60000 });
      assert.equal(await panel.getByText(/^Proposal fingerprint:/).count(), 0, 'Old valid preview is discarded');
      await panel.getByRole('heading', { name: 'Workbook issues' }).waitFor();
      await panel.evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
      await page.screenshot({ path: path.join(output, 'workbook-errors-desktop.png') });
      await page.setViewportSize({ width: 320, height: 740 });
      await panel.getByRole('heading', { name: 'Workbook issues' }).evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: path.join(output, 'workbook-errors-mobile.png') });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await input.setInputFiles({ name: 'bad.xlsm', mimeType: 'application/octet-stream', buffer: Buffer.from('invalid') });
      await panel.getByText(/Choose an .xlsx workbook/).waitFor();
      assert.equal(await panel.locator('article').count(), 0);
      await page.evaluate(() => { window.fixtureWorkerDenied = true; });
      await choose('fixture-proposal.xlsx'); await panel.getByText(/Could not validate the workbook/).waitFor();
      await page.evaluate(() => { window.fixtureWorkerDenied = false; window.fixtureFastExportTimeout = true; });
      await choose('fixture-proposal.xlsx'); await panel.getByText(/Workbook review timed out/).waitFor();
      await page.evaluate(() => { window.fixtureFastExportTimeout = false; });
      await choose('fixture-proposal.xlsx'); await panel.getByRole('button', { name: 'Cancel workbook review' }).click();
      await panel.getByText('Review cleared. Nothing was changed.').waitFor();
      await choose('fixture-proposal.xlsx'); await preview.selectOption('en');
      assert.equal(await panel.locator('article').count(), 0);
      assert.equal(await panel.getByRole('button', { name: 'Cancel workbook review' }).count(), 0);
      await choose('fixture-proposal.xlsx');
      await panel.getByText(/validation issues\. This workbook cannot be imported/).waitFor({ timeout: 60000 });
      await preview.selectOption('ckb');
      await choose('fixture-proposal.xlsx'); await choose('fixture-literal.xlsx');
      await panel.getByText('5 proposed cell changes. Preview only; nothing is saved.', { exact: true }).waitFor({ timeout: 60000 });
      assert.equal(await panel.locator('script').count(), 0); assert.equal(await panel.locator('a[href*="example.invalid"]').count(), 0);
      await panel.getByText('<script>alert(1)</script>', { exact: true }).waitFor();
      await choose('fixture-proposal.xlsx');
      await panel.getByText('27 proposed cell changes. Preview only; nothing is saved.', { exact: true }).waitFor({ timeout: 60000 });
      assert.equal(await panel.getByText(/^Proposal fingerprint:/).innerText(), fingerprint);
      assert.equal(await page.evaluate(() => window.fixtureWorkerStarted - window.fixtureWorkerStopped), 0, 'No import workers leak');
    }
    for (const mode of ['desktop-light', 'mobile-light', 'compact-light', 'desktop-dark', 'mobile-dark']) {
      await page.setViewportSize({ width: 1440, height: 1000 });
      const toggle = page.getByRole('button', { name: mode.endsWith('dark') ? 'Use dark appearance' : 'Use light appearance', exact: true });
      if (await toggle.count()) await toggle.click();
      const viewport = mode.startsWith('compact') ? { width: 320, height: 740 } : mode.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1440, height: 1000 };
      await page.setViewportSize(viewport);
      await center.evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, mode);
      const heading = await center.getByRole('heading', { name: 'Languages', exact: true }).elementHandle();
      await page.waitForFunction(node => {
        const rect = node.getBoundingClientRect();
        return rect.top >= 0 && node.contains(document.elementFromPoint(rect.left + Math.min(60, rect.width / 2), rect.top + rect.height / 2));
      }, heading, { timeout: 3000, polling: 'raf' });
      await page.screenshot({ path: path.join(output, `${mode}.png`) });
      if (testImport) {
        const panel = center.getByRole('region', { name: 'Workbook review', exact: true });
        const changesHeading = await panel.getByRole('heading', { name: 'Proposed changes' }).elementHandle();
        await changesHeading.evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
        await page.waitForFunction(node => { const rect = node.getBoundingClientRect(); return rect.top >= 0 && node.contains(document.elementFromPoint(rect.left + 30, rect.top + rect.height / 2)); }, changesHeading, { timeout: 3000, polling: 'raf' });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${mode} import`);
        await page.screenshot({ path: path.join(output, `${mode}-import.png`) });
      }
      await search.fill(fixture.source);
      const detail = rows.first().locator('details');
      if (await detail.getAttribute('open') === null) {
        await detail.locator('summary').focus(); await page.keyboard.press('Enter');
      }
      assert.equal(await detail.getAttribute('open'), '');
      await rows.first().evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${mode} detail`);
      await page.screenshot({ path: path.join(output, `${mode}-detail.png`) });
      await search.fill('');
      results.push({ mode, viewport, overflow: false, keyboard: 'PASS', stickyHeading: 'PASS' });
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
    fs.writeFileSync(path.join(output, 'visual.json'), JSON.stringify({ passed: true, exportTested: testExport, importTested: testImport, scope: 'Actual local admin, fully intercepted HTTP fixtures. No live account or backend writes.', results, dictionaryEntries: catalog.rows.length, checks: ['Lazy mount', 'Editor draft preserved', 'Keyboard tabs and details', 'English/Sorani/ID search', 'Pagination', 'Source filter', 'Empty state', 'Native font asset', 'LTR/RTL preview', 'Honest coverage and activation boundaries', ...(testExport ? ['Real XLSX download', 'Search never truncates export', 'Worker denial and timeout', 'Cancellation', 'Locale change cancels old export', 'English workbook', 'No worker leaks'] : []), ...(testImport ? ['Real XLSX review and exact diff', 'Change pagination', 'Invalid file replaces old result', 'Worker denial and timeout', 'Cancel and locale switch', 'New file supersedes running review', 'Literal HTML/formulas rendered as text', 'Stable proposal fingerprint', 'No import worker leaks'] : [])], errors, writes }, null, 2));
    console.log(JSON.stringify({ passed: true, modes: results.length, output }));
  } catch (error) {
    if (page) { await page.screenshot({ path: path.join(output, 'failed.png') }); fs.writeFileSync(path.join(output, 'failed.json'), JSON.stringify({ message: error.message, errors, writes, body: (await page.locator('body').innerText()).slice(-12000) }, null, 2)); }
    throw error;
  } finally { await context.close(); await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
