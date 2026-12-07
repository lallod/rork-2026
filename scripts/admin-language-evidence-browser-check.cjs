const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const ExcelJS = require('../apps/web/node_modules/exceljs');
const { previewServer } = require('./admin-language-context-browser-check.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
const mapping = require('../apps/web/app/admin/language-export.generated.json');
const source = require('../apps/web/app/admin/language-source.generated.json');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function main() {
  const out = outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true });
  const { server, assets } = previewServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser; const checks = [], layouts = [], errors = [], external = [];
  const check = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); console.log(`PASS ${name}`); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; } };
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin && route.request().method() === 'GET') return route.continue();
      external.push({ url: route.request().url(), method: route.request().method() }); return route.abort();
    });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    const panel = page.getByRole('region', { name: 'Corrector evidence', exact: true });
    const prepare = () => panel.getByRole('button', { name: 'Prepare review record', exact: true });
    const file = (name, bytes) => page.getByLabel('Review document', { exact: true }).setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(bytes) });
    const fill = async () => {
      await panel.getByLabel('Reviewer name', { exact: true }).fill('Isolated corrector fixture');
      await panel.getByLabel('Review completed (local time)', { exact: true }).fill('2026-10-01T10:00');
      for (const label of ['Language, spelling and grammar reviewed', 'All affected contexts and screen layouts reviewed', 'Sensitive wording and specialist requirements reviewed']) {
        await panel.getByLabel(label, { exact: true }).check();
      }
    };
    let workbook, workbookName, proposalFingerprint;
    await check('Real XLSX export/import opens evidence intake only for a valid changed proposal', async () => {
      assert.equal(await panel.count(), 0);
      const pending = page.waitForEvent('download', { timeout: 90000 });
      await page.getByRole('button', { name: 'Export Excel', exact: true }).click(); const download = await pending;
      workbookName = download.suggestedFilename(); workbook = new ExcelJS.Workbook(); await workbook.xlsx.readFile(await download.path());
      workbook.getWorksheet('Translations').getCell('B2').value = catalog.rows[0].translation + ' \u06cc';
      await page.getByLabel('Translation workbook', { exact: true }).setInputFiles({ name: workbookName, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await workbook.xlsx.writeBuffer()) });
      await panel.waitFor({ timeout: 90000 }); assert.equal(await prepare().isDisabled(), true);
      proposalFingerprint = (await panel.getByText('Bound proposal:', { exact: false }).innerText()).split(': ')[1];
      assert.match(proposalFingerprint, /^[a-f0-9]{64}$/);
    });
    await check('Document bytes and reviewer confirmations produce a bound local preparation, not approval', async () => {
      const bytes = 'Isolated review document\n\u0626\u06d5\u200c\u06cc\n';
      await file('corrector.txt', bytes);
      await panel.getByText(sha(Buffer.from(bytes)), { exact: true }).waitFor();
      assert.equal(await prepare().isDisabled(), true); await fill();
      await prepare().focus(); await page.keyboard.press('Enter');
      await panel.getByText('Review record prepared locally.', { exact: false }).waitFor();
      const pending = page.waitForEvent('download'); await panel.getByRole('button', { name: 'Download review record', exact: true }).click();
      const download = await pending; const record = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
      assert.equal(record.binding.proposalFingerprint, proposalFingerprint); assert.equal(record.binding.catalogHash, catalog.sourceHash);
      assert.equal(record.binding.mappingHash, mapping.sourceHash); assert.equal(record.binding.sourceHash, source.sourceHash);
      assert.equal(record.file.sha256, sha(Buffer.from(bytes))); assert.equal(record.review.evidenceHash, record.file.sha256);
      assert.equal(record.status, 'local-preparation'); assert.equal(record.approval, 'not-granted'); assert.equal(record.activation, 'not-requested');
      assert.equal(record.review.kind, 'external-review'); assert.ok(!JSON.stringify(record).includes('Isolated review document'));
      assert.equal(await panel.getByRole('button', { name: 'Record on server', exact: true }).isDisabled(), true);
      assert.equal(await panel.getByRole('button', { name: 'Approve draft', exact: true }).isDisabled(), true);
      fs.writeFileSync(path.join(out, 'fixture-review-record.json'), JSON.stringify(record, null, 2) + '\n');
    });
    await check('Desktop and phone widths keep form labels, hashes and 44px action targets within the screen', async () => {
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 950 });
        const result = await panel.evaluate(element => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
          controls: [...element.querySelectorAll('button,select,input:not([type="file"]):not([type="checkbox"]),fieldset label')].map(node => ({
            label: node.getAttribute('aria-label') || node.textContent || node.type, height: node.getBoundingClientRect().height,
            left: node.getBoundingClientRect().left, right: node.getBoundingClientRect().right })) }));
        assert.ok(result.scroll <= result.width + 1, JSON.stringify(result));
        assert.ok(result.controls.every(node => node.height >= 43.5 && node.left >= 0 && node.right <= result.width + 1), JSON.stringify(result));
        layouts.push(result); await panel.screenshot({ path: path.join(out, `evidence-${width}.png`) });
      }
    });
    await check('Changing reviewer details invalidates prepared records; self-review remains explicit', async () => {
      await panel.getByLabel('Review type', { exact: true }).selectOption('self-review');
      assert.equal(await panel.getByRole('button', { name: 'Download review record', exact: true }).count(), 0);
      await prepare().click(); await panel.getByRole('button', { name: 'Download review record', exact: true }).waitFor();
      await panel.getByLabel('Reviewer name', { exact: true }).fill(''); assert.equal(await prepare().isDisabled(), true);
      assert.equal(await panel.getByRole('button', { name: 'Download review record', exact: true }).count(), 0);
      await fill();
      await panel.getByLabel('Review completed (local time)', { exact: true }).fill('2099-01-01T10:00');
      await prepare().click(); await panel.getByText('The review time cannot be in the future.', { exact: true }).waitFor();
      assert.equal(await panel.getByRole('button', { name: 'Download review record', exact: true }).count(), 0);
    });
    await check('Replacement clears prior file approval confirmations, including rejected and oversized documents', async () => {
      await file('replacement.txt', 'New review'); await panel.getByText(sha('New review'), { exact: true }).waitFor();
      assert.equal(await panel.locator('input[type="checkbox"]:checked').count(), 0); assert.equal(await prepare().isDisabled(), true);
      await file('not-a-review.html', '<script>alert(1)</script>'); await panel.getByText('Choose a PDF, TXT', { exact: false }).waitFor();
      assert.equal(await panel.getByText(sha('New review'), { exact: true }).count(), 0);
      await file('too-large.txt', Buffer.alloc(10 * 1024 * 1024 + 1)); await panel.getByText('The review document must be between 1 byte and 10 MB.', { exact: true }).waitFor();
      await file('empty.txt', ''); await panel.getByText('The review document must be between 1 byte and 10 MB.', { exact: true }).waitFor();
      assert.equal(await prepare().isDisabled(), true);
    });
    await check('Document content and markup-like filenames remain plain text, never rendered or opened', async () => {
      await file('<img src=x>.txt', '<html><script>throw new Error("executed")</script></html>');
      await panel.getByText('<img src=x>.txt', { exact: true }).waitFor(); assert.equal(await panel.locator('img,iframe,object,embed').count(), 0);
      await panel.getByRole('button', { name: 'Clear review document', exact: true }).click();
    });
    await check('Slow old digest cannot replace a newer file or resurrect a cleared selection', async () => {
      await page.evaluate(() => {
        window.originalDigest = crypto.subtle.digest.bind(crypto.subtle);
        crypto.subtle.digest = function(algorithm, bytes) {
          if (new TextDecoder().decode(bytes) === 'DELAYED') return new Promise(resolve => { window.releaseDigest = async () => resolve(await window.originalDigest(algorithm, bytes)); });
          return window.originalDigest(algorithm, bytes);
        };
      });
      await file('slow.txt', 'DELAYED'); await page.waitForFunction(() => typeof window.releaseDigest === 'function');
      await file('fast.txt', 'FAST'); await panel.getByText(sha('FAST'), { exact: true }).waitFor();
      await page.evaluate(async () => { await window.releaseDigest(); window.releaseDigest = null; });
      assert.equal(await panel.getByText(sha('DELAYED'), { exact: true }).count(), 0);
      await file('slow.txt', 'DELAYED'); await page.waitForFunction(() => typeof window.releaseDigest === 'function');
      await panel.getByRole('button', { name: 'Clear review document', exact: true }).click();
      await page.evaluate(async () => { await window.releaseDigest(); window.releaseDigest = null; });
      assert.equal(await prepare().isDisabled(), true); assert.equal(await panel.getByText(sha('DELAYED'), { exact: true }).count(), 0);
      await page.evaluate(() => { crypto.subtle.digest = window.originalDigest; });
    });
    await check('Read failures and identification timeouts clear evidence instead of reusing the prior file', async () => {
      await page.evaluate(() => { window.originalRead = FileReader.prototype.readAsArrayBuffer; FileReader.prototype.readAsArrayBuffer = function() { throw new Error('Injected read failure'); }; });
      await file('failed.txt', 'failure'); await panel.getByText('Could not read the document. Nothing was uploaded.', { exact: true }).waitFor();
      await page.evaluate(() => {
        FileReader.prototype.readAsArrayBuffer = window.originalRead;
        window.originalTimer = window.setTimeout; window.setTimeout = (fn, ms, ...args) => window.originalTimer(fn, ms === 15000 ? 150 : ms, ...args);
        crypto.subtle.digest = (algorithm, bytes) => new Promise(resolve => { window.releaseTimeoutDigest = async () => resolve(await window.originalDigest(algorithm, bytes)); });
      });
      await file('timeout.txt', 'TIMEOUT'); await panel.getByText('Document identification timed out. Select it again.', { exact: true }).waitFor();
      await page.evaluate(async () => { await window.releaseTimeoutDigest(); crypto.subtle.digest = window.originalDigest; window.setTimeout = window.originalTimer; });
      assert.equal(await prepare().isDisabled(), true); assert.equal(await panel.getByText(sha('TIMEOUT'), { exact: true }).count(), 0);
    });
    await check('A replaced Excel proposal invalidates the complete file-bound review preparation', async () => {
      await file('corrector.txt', 'old record'); await panel.getByText(sha('old record'), { exact: true }).waitFor(); await fill(); await prepare().click();
      await panel.getByRole('button', { name: 'Download review record', exact: true }).waitFor();
      workbook.getWorksheet('Translations').getCell('B2').value += ' \u06cc';
      await page.getByLabel('Translation workbook', { exact: true }).setInputFiles({ name: workbookName, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await workbook.xlsx.writeBuffer()) });
      await panel.waitFor({ timeout: 90000 });
      assert.notEqual((await panel.getByText('Bound proposal:', { exact: false }).innerText()).split(': ')[1], proposalFingerprint);
      assert.equal(await panel.getByLabel('Reviewer name', { exact: true }).inputValue(), ''); assert.equal(await panel.locator('input:checked').count(), 0);
      assert.equal(await panel.getByRole('button', { name: 'Download review record', exact: true }).count(), 0);
      assert.equal(await prepare().isDisabled(), true);
    });
    await check('Locale change clears evidence and all file selections without persisting private reviewer data', async () => {
      await file('corrector.txt', 'final selection'); await panel.getByText(sha('final selection'), { exact: true }).waitFor(); await fill();
      await page.getByRole('combobox', { name: 'Preview language', exact: true }).selectOption('en'); assert.equal(await panel.count(), 0);
      await page.getByRole('combobox', { name: 'Preview language', exact: true }).selectOption('ckb'); assert.equal(await panel.count(), 0);
      assert.deepEqual(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length })), { local: 0, session: 0 });
      assert.deepEqual(external, []); assert.deepEqual(errors, []);
    });
  } catch (error) { if (!checks.some(row => row.status === 'FAIL')) checks.push({ name: 'Browser setup', status: 'FAIL', detail: error.message }); }
  finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
  const report = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'),
    scope: 'Actual local React UI, XLSX workers and Chromium; opaque evidence hashing and local JSON download only. No login, account, API, database, approval, document-content verification or mobile device acceptance.',
    checks, layouts, errors, external, bundles: [...assets].map(([file, bytes]) => ({ file, sha256: sha(bytes) })) };
  fs.writeFileSync(path.join(out, 'browser-results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
