const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const { chromium } = require(require.resolve('playwright', { paths: [path.join(root, 'rork-2026-main/expo')] }));
const baseUrl = process.env.ADMIN_LOCAL_UI_URL || 'http://127.0.0.1:3001';
const origin = new URL(baseUrl).origin;
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(baseUrl).hostname)) throw new Error('Only a local admin server may be tested');
const output = path.join(root, 'tmp/admin-local-ui');
fs.mkdirSync(output, { recursive: true });
const project = 'jajzwkfwuoxkvisvznet';
const userId = '10000000-0000-4000-8000-000000000001';
const modes = (process.env.ADMIN_LOCAL_UI_MODES || 'desktop-light,mobile-light,desktop-dark,mobile-dark').split(',');
if (!modes.length || modes.some((mode) => !['desktop-light', 'mobile-light', 'desktop-dark', 'mobile-dark'].includes(mode))) throw new Error('Unsupported admin view');
const profile = { user_id: userId, id: userId, display_name: 'Local UI fixture', role: 'super_admin', status: 'active', is_synthetic_user: false, deleted_at: null, created_at: '2026-09-01T12:00:00Z' };

async function main() {
  const axeResponse = await fetch('https://cdn.jsdelivr.net/npm/axe-core@4.10.3/axe.min.js');
  if (!axeResponse.ok) throw new Error('Could not load accessibility test engine');
  const axeSource = await axeResponse.text();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const blocked = [];
  const pageErrors = [];
  const results = [];
  try {
    // All remote traffic is intercepted. The fabricated session never reaches Supabase.
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') return route.continue();
      if (url.hostname !== `${project}.supabase.co`) {
        blocked.push({ method: request.method(), path: url.pathname });
        return route.abort();
      }
      let payload = [];
      if (url.pathname === '/auth/v1/user') payload = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'local-ui@example.invalid', factors: [] };
      else if (url.pathname === '/rest/v1/rpc/admin_profiles') {
        const body = request.postDataJSON() || {};
        payload = body.target_user_id ? profile : [profile];
      } else if (url.pathname === '/rest/v1/profiles') payload = [profile];
      else if (url.pathname === '/storage/v1/bucket') payload = [];
      else if (url.pathname.startsWith('/functions/')) payload = { data: [], ok: true };
      else if (!url.pathname.startsWith('/rest/v1/')) {
        blocked.push({ method: request.method(), path: url.pathname });
        return route.fulfill({ status: 503, json: { message: 'External operation unavailable in local UI test' } });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': '0-0/0' }, body: JSON.stringify(payload) });
    });
    const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: userId, aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3600, aud: 'authenticated' })).toString('base64url')}.${Buffer.from('local-ui-not-a-valid-signature').toString('base64url')}`;
    await context.addInitScript(({ projectRef, fixtureToken, id }) => {
      sessionStorage.setItem(`sb-${projectRef}-auth-token`, JSON.stringify({ access_token: fixtureToken, refresh_token: 'local-ui-not-a-real-token', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id, aud: 'authenticated', role: 'authenticated', email: 'local-ui@example.invalid', factors: [] } }));
    }, { projectRef: project, fixtureToken: token, id: userId });
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(`${origin}/admin`, { waitUntil: 'domcontentloaded' });
    const nav = page.getByRole('navigation', { name: 'Admin sections' });
    await nav.waitFor({ state: 'visible', timeout: 30000 });
    await page.locator('.admin-v2-live-loading').waitFor({ state: 'hidden', timeout: 30000 });
    const labels = await nav.locator('button[aria-label]').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
    assert.ok(labels.length >= 20, 'Expected full admin navigation');
    await nav.getByRole('button', { name: 'Launch Center', exact: true }).click();
    await page.locator('details.admin-launch-history > summary').click();
    await page.getByRole('button', { name: 'Show all saved records', exact: true }).click();
    const launchTask = page.locator('article.admin-launch-task').first();
    const notes = launchTask.getByRole('textbox', { name: 'Admin notes', exact: true });
    const evidence = launchTask.getByRole('textbox', { name: 'Evidence or link', exact: true });
    await notes.fill('Local fixture note');
    await evidence.click();
    await page.getByText('Saved on this device.', { exact: true }).waitFor();
    assert.equal(await evidence.evaluate(element => document.activeElement === element), true, 'Saving notes must not replace the focused evidence field');
    await evidence.fill('Local fixture proof');
    await notes.click();
    assert.equal(await notes.evaluate(element => document.activeElement === element), true, 'Saving evidence must not replace the focused notes field');
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      window.restoreFixtureStorage = () => { Storage.prototype.setItem = original; };
      Storage.prototype.setItem = function (key, value) {
        if (key === 'kurdlove-admin-launch-center-v1') throw new Error('Fixture storage quota exceeded');
        return original.call(this, key, value);
      };
    });
    await notes.fill('Unsaved fixture note retained after storage failure');
    await evidence.click();
    await page.getByText('Fixture storage quota exceeded', { exact: true }).waitFor();
    assert.equal(await notes.inputValue(), 'Unsaved fixture note retained after storage failure');
    await page.evaluate(() => window.restoreFixtureStorage());
    await notes.focus();
    await evidence.click();
    await page.getByText('Saved on this device.', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(output, 'launch-center-editing.png'), fullPage: true });
    for (const mode of modes) {
      const mobile = mode.startsWith('mobile');
      await page.setViewportSize({ width: 1440, height: 900 });
      const appearance = page.getByRole('button', { name: mode.endsWith('dark') ? 'Use dark appearance' : 'Use light appearance', exact: true });
      if (await appearance.count()) await appearance.click();
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
      for (const label of labels) {
        if (mobile) await page.getByRole('button', { name: 'Open admin navigation', exact: true }).click();
        const button = nav.getByRole('button', { name: label, exact: true });
        await button.scrollIntoViewIfNeeded();
        await button.click();
        await page.waitForTimeout(300);
        await page.addScriptTag({ content: axeSource });
        const scan = await page.evaluate(async () => {
          const main = document.querySelector('#admin-workspace-content');
          const result = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } });
          return { overflow: document.documentElement.scrollWidth > innerWidth + 1, textLength: main?.textContent?.trim().length || 0,
            violations: result.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.map((node) => ({ target: node.target, html: node.html.slice(0, 300), reason: node.failureSummary })) })) };
        });
        results.push({ mode, label, ...scan });
        if (['Action Center', 'Users', 'Release Settings'].includes(label)) await page.screenshot({ path: path.join(output, `${mode}-${label.toLowerCase().replaceAll(' ', '-')}.png`), fullPage: true });
      }
    }
    // Regression: collapsing on desktop must not disable mobile group toggles.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    const menu = page.getByRole('button', { name: 'Open admin navigation', exact: true });
    await menu.click();
    const group = nav.locator('section').first();
    const toggle = group.locator('button[aria-expanded]');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await group.locator('button[aria-label]').count(), 0, 'Closed mobile group must remove its items');
    await page.keyboard.press('Escape');
    assert.equal(await menu.evaluate((element) => document.activeElement === element), true, 'Escape returns focus to menu');
  } finally {
    await context.close();
    await browser.close();
  }
  const findings = results.filter((result) => result.overflow || result.textLength < 20 || result.violations.length);
  const report = { scope: 'Offline browser fixtures only. Every remote request is intercepted; no valid credentials or database writes. Not a live authorization or data-integrity test.', ok: findings.length === 0 && pageErrors.length === 0 && blocked.length === 0,
    baseUrl: origin, builtAdminId: fs.readFileSync(path.join(root, 'apps/web/.next/BUILD_ID'), 'utf8').trim(),
    sections: results.length, launchEditing: 'PASS: focus retention, failed-storage draft retention and retry', findings, pageErrors, blocked, results };
  fs.writeFileSync(path.join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ ok: report.ok, sections: report.sections, launchEditing: report.launchEditing, findingCount: findings.length, pageErrors, blocked, report: path.join(output, 'report.json') }, null, 2));
  if (!report.ok) process.exitCode = 1;
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
