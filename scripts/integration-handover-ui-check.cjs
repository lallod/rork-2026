const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { build } = require(require.resolve('esbuild', { paths: [path.resolve('apps/web')] }));
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { integrationCatalog } = loadSource('apps/web/app/admin/integrationCatalog.ts');
const output = path.resolve(process.env.C01_HANDOVER_OUTPUT || 'docs/verification/c01-account-handover-2026-10-12');
const preview = process.argv.includes('--serve');
const checks = [], screens = [], unexpectedRequests = [], errors = [];
const sourceFiles = ['apps/web/app/admin/IntegrationOverview.tsx', 'apps/web/app/admin/IntegrationOverview.module.css', 'apps/web/app/admin/integrationCatalog.ts'];
const protectedFiles = ['apps/web/app/admin/ProviderIntegrations.tsx', 'apps/web/app/admin/IntegrationAssurance.tsx', 'apps/web/app/admin/integrationAssuranceClient.ts', 'apps/web/app/admin/integrationAssuranceEditor.ts', 'apps/web/app/admin/providerMetadata.ts', 'packages/shared/src/integrationAssurance.ts'];
const hashes = files => files.map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));

async function main() {
  const before = hashes(protectedFiles);
  const bundle = await build({
    stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import Overview from './app/admin/IntegrationOverview'; createRoot(document.getElementById('root')).render(<Overview saved={null} unavailable={true} />);`,
      resolveDir: path.resolve('apps/web'), sourcefile: 'handover-preview.tsx', loader: 'tsx' },
    absWorkingDir: path.resolve('apps/web'), bundle: true, write: false, outdir: path.resolve('tmp/c01-handover-ui-bundle'),
    jsx: 'automatic', minify: false, define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_SUPABASE_URL': '"https://jajzwkfwuoxkvisvznet.supabase.co"' },
  });
  const javascript = bundle.outputFiles.find(file => file.path.endsWith('.js')).contents;
  const stylesheet = bundle.outputFiles.find(file => file.path.endsWith('.css')).contents;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KurdLove integration guide preview</title><link rel="stylesheet" href="/guide.css"><style>*{box-sizing:border-box}body{margin:0;padding:16px;background:#f7f8fa;color:#202720;font-family:Arial,sans-serif}main{max-width:1040px;margin:auto}body[data-dark]{--text:#eef2ef;--text-muted:#bdc8c1;--border:#45514a;--surface:#15231c;--surface-elevated:#25382d;--accent:#91d5ae;background:#101913;color:var(--text)}</style></head><body><main id="root"></main><script src="/guide.js"></script></body></html>`;
  const server = http.createServer((request, response) => {
    if (request.method !== 'GET') { response.writeHead(405); response.end(); return; }
    const resources = { '/': ['text/html; charset=utf-8', html], '/guide.js': ['text/javascript', javascript], '/guide.css': ['text/css', stylesheet], '/favicon.ico': ['image/x-icon', ''] };
    const resource = resources[request.url];
    response.writeHead(resource ? 200 : 404, { 'Content-Type': resource?.[0] || 'text/plain', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src 'self' data:; base-uri 'none'; form-action 'none'" });
    response.end(resource?.[1] || 'Not found');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(preview ? 3048 : 0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  if (preview) { console.log(`Read-only component preview: ${origin}`); return; }
  fs.mkdirSync(output, { recursive: true });
  let browser, context, page;
  try {
    browser = await chromium.launch({ headless: true });
    context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', route => {
      const request = route.request();
      if (new URL(request.url()).origin === origin && request.method() === 'GET') return route.continue();
      unexpectedRequests.push({ method: request.method(), origin: new URL(request.url()).origin });
      return route.abort();
    });
    page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin, { waitUntil: 'networkidle' });
    const root = page.getByRole('region', { name: 'Integration setup overview' });
    await root.waitFor();
    assert.equal(await root.locator('[data-handover-id]').count(), 9);
    assert.equal(await root.locator('[data-handover-id][open]').count(), 0);
    checks.push('All nine guides start collapsed');
    for (const item of integrationCatalog) {
      const integration = root.locator(`[data-integration-id="${item.id}"]`);
      await integration.locator(':scope > summary').click();
      const guide = integration.locator('[data-handover-id]');
      const summary = guide.locator(':scope > summary');
      await summary.focus(); await page.keyboard.press('Enter');
      assert.equal(await guide.getAttribute('open'), '');
      assert.ok((await guide.innerText()).includes(item.handover.identity));
      assert.equal(await guide.locator('ol > li').count(), 3);
      assert.equal(await guide.locator('input, textarea, select, button, form').count(), 0);
      const link = guide.getByRole('link', { name: 'Official account guidance' });
      assert.equal(await link.getAttribute('href'), item.handover.docs);
      assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
      assert.ok((await guide.innerText()).includes('Keep provider MFA enabled'));
      assert.ok((await guide.innerText()).includes('not proof that a handover passed'));
      assert.equal(await integration.getByText('Not evidenced here', { exact: true }).count(), 2);
      await page.keyboard.press('Space'); assert.equal(await guide.getAttribute('open'), null);
      await integration.locator(':scope > summary').click();
      checks.push(`${item.id}: keyboard, exact guidance/link, no secret inputs or actions, no automatic verification`);
    }
    await root.getByRole('searchbox').fill('monitoring');
    assert.equal(await root.locator('[data-integration-id]').count(), 1);
    await root.getByRole('searchbox').fill('does-not-exist');
    assert.equal(await root.getByText('No integrations match this search.').count(), 1);
    await root.getByRole('searchbox').fill('');
    checks.push('Existing search and empty state preserved');
    for (const mode of [
      { id: 'desktop', width: 1440, dark: false }, { id: 'mobile', width: 390, dark: false },
      { id: 'narrow', width: 320, dark: false }, { id: 'dark-mobile', width: 390, dark: true },
      { id: 'rtl-mobile', width: 390, dark: false, rtl: true }, { id: 'zoom-mobile', width: 390, dark: false, zoom: 1.3 },
    ]) {
      await page.setViewportSize({ width: mode.width, height: 844 });
      await page.evaluate(mode => {
        document.body.toggleAttribute('data-dark', mode.dark);
        document.documentElement.dir = mode.rtl ? 'rtl' : 'ltr';
        document.body.style.zoom = String(mode.zoom || 1);
      }, mode);
      const integration = root.locator('[data-integration-id="monitoring"]');
      await integration.locator(':scope > summary').click();
      const guide = integration.locator('[data-handover-id]');
      await guide.locator(':scope > summary').click();
      await guide.evaluate(node => node.scrollIntoView({ block: 'start' }));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, mode.id);
      const bounds = await guide.locator(':scope > summary').evaluate(node => {
        const elements = [...node.children].map(child => { const r = child.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
        return { height: node.getBoundingClientRect().height, elements };
      });
      assert.ok(bounds.height >= 44, mode.id);
      for (let a = 0; a < bounds.elements.length; a++) for (let b = a + 1; b < bounds.elements.length; b++) {
        const x = bounds.elements[a], y = bounds.elements[b];
        assert.ok(x.right <= y.left + 1 || y.right <= x.left + 1 || x.bottom <= y.top + 1 || y.bottom <= x.top + 1, `${mode.id}: summary overlap`);
      }
      assert.equal(await guide.locator(':scope > summary > svg:last-child').evaluate(node => getComputedStyle(node).transitionDuration), '0s');
      const filename = `${mode.id}.png`;
      await page.screenshot({ path: path.join(output, filename), fullPage: true });
      screens.push({ ...mode, file: filename, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(output, filename))).digest('hex'), minimumTargetHeight: 44, overflow: false, summaryOverlap: false });
      await integration.locator(':scope > summary').click();
      await guide.evaluate(node => { node.open = false; });
    }
    checks.push('Six layout modes: desktop, mobile, 320px, dark, RTL, 130% zoom; reduced motion and no overflow');
    assert.deepEqual(unexpectedRequests, []); assert.deepEqual(errors, []);
    assert.deepEqual(hashes(protectedFiles), before);
    checks.push('No external requests, runtime errors or protected source changes');
    fs.writeFileSync(path.join(output, 'readback.json'), JSON.stringify({ status: 'PASS', scope: 'Actual isolated IntegrationOverview component and CSS with no saved metadata, no authenticated admin session and no provider/backend calls. Not hosted handover or physical device acceptance.', checks, screens, sources: hashes(sourceFiles), protectedSources: before, unexpectedRequests, errors }, null, 2));
    console.log(JSON.stringify({ status: 'PASS', checks: checks.length, screens: screens.length, output }));
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(output, 'failed.png'), fullPage: true });
    fs.writeFileSync(path.join(output, 'failed.json'), JSON.stringify({ message: error.message, checks, unexpectedRequests, errors }, null, 2));
    throw error;
  } finally {
    await context?.close(); await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
