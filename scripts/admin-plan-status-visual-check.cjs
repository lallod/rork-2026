const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const origin = process.env.ADMIN_LOCAL_UI_URL || 'http://127.0.0.1:3012';
if (!['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)) throw new Error('Local preview only');
const output = path.resolve(process.env.ADMIN_PLAN_VISUAL_OUTPUT || 'docs/verification/c01-plan-status-2026-10-04');
const project = 'jajzwkfwuoxkvisvznet', userId = '10000000-0000-4000-8000-000000000001';
const snapshot = require('../apps/web/app/admin/launch-status.generated.json');
const detailTaskId = process.env.ADMIN_PLAN_VISUAL_TASK || 'C01';
const detailTask = snapshot.tasks.find(task => task.id === detailTaskId);
if (!detailTask) throw new Error('Choose an existing canonical task ID');
const profile = { user_id: userId, id: userId, display_name: 'Local UI fixture', role: 'super_admin', status: 'active', is_synthetic_user: false, deleted_at: null };
const stored = [{ id: '20000000-0000-4000-8000-000000000001', slug: 'account-deletion-worker', status: 'done', notes: 'Existing saved note', evidence: 'Historical fixture proof', updated_at: '2026-09-01T12:00:00Z' }];

async function main() {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = [], writes = [], results = [], requests = [];
  let releaseWrite;
  let page;
  try {
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') return route.continue();
      requests.push(`${request.method()} ${url.hostname}${url.pathname}`);
      if (url.hostname !== `${project}.supabase.co`) return route.abort();
      let payload = [];
      if (url.pathname === '/auth/v1/user') payload = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.invalid', factors: [] };
      else if (url.pathname === '/rest/v1/rpc/admin_profiles') payload = request.postDataJSON()?.target_user_id ? profile : [profile];
      else if (url.pathname === '/rest/v1/profiles') payload = [profile];
      else if (url.pathname === '/rest/v1/admin_launch_tasks') {
        if (request.method() === 'PATCH') {
          const patch = request.postDataJSON(); writes.push(patch);
          await new Promise(resolve => { releaseWrite = resolve; });
          Object.assign(stored[0], patch, { updated_at: '2026-10-04T17:00:00Z' }); payload = stored[0];
        } else payload = stored;
      } else if (url.pathname.startsWith('/functions/')) payload = { data: [], ok: true };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
    });
    const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: userId, aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3600, aud: 'authenticated' })).toString('base64url')}.${Buffer.from('invalid-fixture-signature').toString('base64url')}`;
    await context.addInitScript(({ project, token, userId }) => sessionStorage.setItem(`sb-${project}-auth-token`, JSON.stringify({ access_token: token, refresh_token: 'invalid-fixture-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: userId, email: 'fixture@example.invalid', factors: [] } })), { project, token, userId });
    page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/admin`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    const nav = page.getByRole('navigation', { name: 'Admin sections' });
    await nav.waitFor({ timeout: 60000 });
    await nav.getByRole('button', { name: 'Launch Center', exact: true }).click();
    const plan = page.getByRole('region', { name: 'Canonical plan status' });
    await plan.waitFor();
    assert.equal(await plan.locator('[data-plan-id]').count(), 32);
    assert.deepEqual(await plan.locator('[data-plan-id]').evaluateAll(nodes => nodes.map(node => node.dataset.planId)), snapshot.tasks.map(task => task.id));
    const c05 = plan.locator('[data-plan-id="C05"]');
    assert.ok((await c05.innerText()).includes('Part delivered'), 'Saved legacy done status must not mark C05 verified');
    await c05.locator('summary').first().click();
    assert.ok((await c05.innerText()).includes(snapshot.tasks.find(task => task.id === 'C05').remainder));
    await plan.getByRole('searchbox').fill(detailTaskId);
    assert.ok(await plan.locator(`[data-plan-id="${detailTaskId}"]`).count());
    await plan.getByRole('searchbox').fill('no-such-plan-task');
    assert.equal(await plan.locator('[data-plan-id]').count(), 0);
    await plan.getByRole('searchbox').fill('');
    await plan.getByLabel('Plan status filter').selectOption('VERIFISERT');
    assert.equal(await plan.locator('[data-plan-id]').count(), snapshot.tasks.filter(task => task.status === 'VERIFISERT').length);
    await plan.getByLabel('Plan status filter').selectOption('all');
    const downloadPromise = page.waitForEvent('download');
    await plan.getByRole('button', { name: 'Export status' }).click();
    const download = await downloadPromise;
    const downloaded = await download.path();
    assert.deepEqual(JSON.parse(fs.readFileSync(downloaded, 'utf8')), snapshot);
    if (await c05.getAttribute('open') === null) await c05.locator('summary').first().click();
    await c05.getByRole('button', { name: 'Related saved notes' }).click();
    const history = page.locator('details.admin-launch-history');
    assert.equal(await history.getAttribute('open'), '');
    const task = history.locator('article.admin-launch-task').filter({ hasText: 'Scheduled account deletion evidence' });
    const notes = task.getByRole('textbox', { name: 'Admin notes', exact: true });
    assert.equal(await notes.inputValue(), 'Existing saved note');
    await notes.fill('Saved replacement note');
    await task.getByRole('textbox', { name: 'Evidence or link', exact: true }).focus();
    await page.waitForFunction(() => document.body.innerText.includes('Saving...'));
    await notes.fill('Newer unsaved draft');
    while (!releaseWrite) await new Promise(resolve => setTimeout(resolve, 10));
    releaseWrite();
    await page.getByText('Launch progress saved to Supabase.', { exact: true }).waitFor();
    assert.equal(await notes.inputValue(), 'Newer unsaved draft');
    assert.deepEqual(Object.keys(writes[0]).sort(), ['notes', 'updated_by']);
    assert.equal(writes[0].notes, 'Saved replacement note');
    // Discard only this synthetic unsaved UI draft before taking screenshots.
    await notes.fill('Saved replacement note');
    await history.locator('summary').first().click();
    await c05.locator('summary').first().click();
    for (const mode of ['desktop-light', 'mobile-light', 'desktop-dark', 'mobile-dark']) {
      await page.setViewportSize({ width: 1440, height: 1000 });
      const toggle = page.getByRole('button', { name: mode.endsWith('dark') ? 'Use dark appearance' : 'Use light appearance', exact: true });
      if (await toggle.count()) await toggle.click();
      await page.setViewportSize(mode.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
      await page.evaluate(() => window.scrollTo(0, 0));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      const colors = await plan.evaluate(node => ({ text: getComputedStyle(node).color, background: getComputedStyle(node.closest('[data-appearance]')).backgroundColor }));
      assert.equal(overflow, false, mode);
      await page.screenshot({ path: path.join(output, `${mode}.png`), fullPage: false });
      const detail = plan.locator(`[data-plan-id="${detailTaskId}"]`);
      await detail.locator('summary').first().focus();
      await page.keyboard.press('Enter');
      assert.equal(await detail.getAttribute('open'), '', 'Keyboard opens plan details');
      assert.ok((await detail.innerText()).includes(detailTask.remainder), 'Rendered remainder matches the current plan');
      await detail.evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
      const detailBounds = await detail.boundingBox();
      assert.ok(detailBounds && detailBounds.y > -16 && detailBounds.y < 100, 'Expanded task heading is visible in the screenshot');
      const expandedOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      assert.equal(expandedOverflow, false, `${mode} expanded`);
      await page.screenshot({ path: path.join(output, `${mode}-detail.png`), fullPage: false });
      await detail.locator('summary').first().click();
      results.push({ mode, overflow, expandedOverflow, keyboardDetails: 'PASS', colors });
    }
    assert.equal(errors.length, 0, errors.join('\n'));
    fs.writeFileSync(path.join(output, 'visual.json'), JSON.stringify({ scope: 'Actual admin in Chromium with isolated HTTP fixtures. No real session or server mutations.', passed: true, taskCount: 32, detailTaskId, currentRemainder: 'PASS', search: 'PASS', statusFilter: 'PASS', export: 'PASS', oldNotes: 'PASS', concurrentDraft: 'PASS', legacyStatusDoesNotOverridePlan: 'PASS', errors, results }, null, 2));
    console.log(JSON.stringify({ passed: true, modes: results.length, output }));
  } catch (error) {
    if (page) {
      await page.screenshot({ path: path.join(output, 'failed.png') });
      fs.writeFileSync(path.join(output, 'failed.json'), JSON.stringify({ message: error.message, errors, requests, body: (await page.locator('body').innerText()).slice(0, 4000) }, null, 2));
    }
    throw error;
  } finally { releaseWrite?.(); await context.close(); await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
