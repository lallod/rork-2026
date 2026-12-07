const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { providerDefaults } = loadSource('apps/web/app/admin/providerMetadata.ts', { globals: { URL } });
const origin = process.env.ADMIN_LOCAL_UI_URL || 'http://127.0.0.1:3031';
if (!['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)) throw new Error('Local preview only');
const output = path.resolve('docs/verification/c01-integration-ui-2026-10-09');
const project = 'jajzwkfwuoxkvisvznet', userId = '10000000-0000-4000-8000-000000000001';
const profile = { user_id: userId, id: userId, display_name: 'Local UI fixture', role: 'super_admin', status: 'active', is_synthetic_user: false, deleted_at: null };
const release = { environment: 'production', release_stage: 'internal', legal_entity_name: null, legal_country: null, support_email: null, public_origin: null, primary_locale: 'en-US', public_locales: ['en-US'], app_version: '1.0.0', ios_bundle_id: 'com.kurdlove.app', ios_build_number: null, ios_build_id: null, ios_build_status: 'not_started', android_package_name: 'com.kurdlove.app', android_version_code: null, android_build_id: null, android_build_status: 'not_started', release_commit_sha: null, notes: '', updated_at: '2026-01-01T10:00:00Z' };
const stateFor = integrationId => ({ schemaVersion: 1, scope: { projectRef: project, environment: 'staging' }, integrationId, revision: 0,
  details: { ownerName: null, expiryState: 'unknown', expiresOn: null }, updatedAt: null, history: [], nextBeforeRevision: null, evidenceVerification: 'operator_reference_only' });
async function main() {
  fs.mkdirSync(output, { recursive: true }); const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const states = new Map(), receipts = new Map(), requests = [], errors = [], checks = [], screens = [];
  let page, mode = 'normal', installed = false, releaseWrite, wrongScope = false;
  const current = id => { if (!states.has(id)) states.set(id, stateFor(id)); return states.get(id); };
  try {
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') return route.continue();
      if (url.hostname !== `${project}.supabase.co`) return route.abort();
      const respond = (payload, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });
      let payload = [];
      if (url.pathname === '/auth/v1/user') payload = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.invalid', factors: [] };
      else if (url.pathname === '/rest/v1/rpc/admin_profiles') payload = request.postDataJSON()?.target_user_id ? profile : [profile];
      else if (url.pathname === '/rest/v1/profiles') payload = [profile];
      else if (url.pathname === '/rest/v1/release_settings') payload = release;
      else if (url.pathname === '/rest/v1/release_provider_settings') payload = { ...providerDefaults, environment: 'production', updated_at: '2026-01-01T10:00:00Z' };
      else if (url.pathname === '/rest/v1/rpc/admin_read_integration_assurance') {
        const args = request.postDataJSON(); requests.push({ read: args });
        assert.deepEqual(args.target, { projectRef: project, environment: 'staging' });
        if (!installed) return respond({ message: 'C01_NOT_CONFIGURED' }, 400);
        const row = current(args.integration_id), before = args.before_revision || row.revision + 1;
        const history = row.history.filter(item => item.revision < before).slice(0, 20);
        payload = { ...row, history, nextBeforeRevision: history.at(-1)?.revision > 1 ? history.at(-1).revision : null };
        if (wrongScope) payload.scope = { ...payload.scope, environment: 'production' };
      } else if (url.pathname === '/rest/v1/rpc/admin_record_integration_assurance') {
        const args = request.postDataJSON(); requests.push({ write: args }); const command = args.command;
        assert.deepEqual(args.target, { projectRef: project, environment: 'staging' });
        if (mode === 'denied') return respond({ message: 'C01_DENIED' }, 403);
        if (mode === 'hold') await new Promise(resolve => { releaseWrite = resolve; });
        const row = current(command.integrationId);
        if (mode === 'conflict') return respond({ message: 'C01_REVISION_CONFLICT' }, 409);
        if (receipts.has(command.operationId)) return respond(receipts.get(command.operationId));
        assert.equal(command.expectedRevision, row.revision);
        row.revision++; row.updatedAt = new Date().toISOString();
        if (command.action === 'set_details') row.details = command.data;
        row.history.unshift({ revision: row.revision, operationId: command.operationId, action: command.action, data: command.data, recordedAt: row.updatedAt, recordedBy: userId });
        payload = { schemaVersion: 1, scope: row.scope, integrationId: row.integrationId, operationId: command.operationId, revision: row.revision, recordedAt: row.updatedAt };
        receipts.set(command.operationId, payload);
        if (mode === 'lost') return respond({ message: 'internal diagnostic must not be shown' }, 503);
      } else if (url.pathname.startsWith('/functions/')) payload = { data: [], ok: true };
      return respond(payload);
    });
    const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: userId, aal: 'aal1', exp: Math.floor(Date.now() / 1000) + 3600, aud: 'authenticated' })).toString('base64url')}.${Buffer.from('invalid-fixture-signature').toString('base64url')}`;
    await context.addInitScript(({ project, token, userId }) => {
      sessionStorage.setItem(`sb-${project}-auth-token`, JSON.stringify({ access_token: token, refresh_token: 'invalid-fixture-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: userId, email: 'fixture@example.invalid', factors: [] } }));
    }, { project, token, userId });
    page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    async function open() {
      await page.goto(`${origin}/admin`, { waitUntil: 'domcontentloaded', timeout: 180000 });
      const nav = page.getByRole('navigation', { name: 'Admin sections' }); await nav.waitFor({ timeout: 120000 });
      await nav.getByRole('button', { name: 'Launch Center', exact: true }).click();
      await page.getByRole('button', { name: 'Open integration setup', exact: true }).click();
      await page.getByRole('region', { name: 'Integration records', exact: true }).waitFor();
    }
    await open();
    const panel = page.getByRole('region', { name: 'Integration records', exact: true });
    const owner = panel.getByRole('textbox', { name: 'Named owner', exact: true });
    const select = panel.getByRole('combobox', { name: 'Integration record', exact: true });
    const reload = panel.getByRole('button', { name: 'Reload record', exact: true });
    const save = panel.getByRole('button', { name: 'Save owner and expiry', exact: true });
    const done = () => panel.locator('[role="status"]').filter({ hasText: 'Working on integration records...' }).waitFor({ state: 'hidden' });
    await panel.getByText(/not installed or configured/).waitFor(); assert.equal(await owner.isDisabled(), true); checks.push('Missing installation fails closed');
    installed = true; await reload.click(); await done(); assert.equal(await owner.isEnabled(), true); assert.equal(await panel.getByText('No recorded changes or tests.').count(), 1);
    await owner.fill('\u0644\u0627\u0644\u06c6 \u0626\u0627\u0632\u0627\u062f'); await panel.getByLabel('Expiry status', { exact: true }).selectOption('date'); await panel.getByLabel('Expiry date', { exact: true }).fill('2027-01-01');
    assert.equal(await select.isDisabled(), true); assert.equal(await reload.isDisabled(), true); checks.push('Sorani owner and explicit expiry; dirty draft blocks switch');
    mode = 'denied'; await save.click(); await panel.getByText(/current account cannot perform/).waitFor(); assert.ok((await owner.inputValue()).startsWith('\u0644')); checks.push('Denied save retains owner draft');
    mode = 'hold'; await save.click(); await page.waitForTimeout(100); assert.equal(await owner.isDisabled(), true); assert.equal(await save.isDisabled(), true);
    while (!releaseWrite) await new Promise(resolve => setTimeout(resolve, 10)); releaseWrite(); releaseWrite = null; await done(); assert.equal(current('supabase').revision, 1); checks.push('Pending save locks editing; acknowledged write reloads history');
    await owner.fill('Fixture Updated'); mode = 'lost'; await save.click(); await panel.getByText(/save is not confirmed/).waitFor();
    assert.equal(await select.isDisabled(), true); assert.equal(await owner.isDisabled(), true); assert.equal(current('supabase').revision, 2);
    mode = 'normal'; await panel.getByRole('button', { name: 'Retry save confirmation' }).click(); await done();
    const retryWrites = requests.filter(x => x.write).slice(-2); assert.deepEqual(retryWrites[0], retryWrites[1]); assert.equal(current('supabase').revision, 2); checks.push('Lost acknowledgement retries same identity without duplicate history');
    await owner.fill('Conflicting Draft'); mode = 'conflict'; await save.click(); await panel.getByText(/record changed elsewhere/).waitFor(); assert.equal(await owner.inputValue(), 'Conflicting Draft'); assert.equal(await save.isDisabled(), true);
    mode = 'normal'; await panel.getByRole('button', { name: 'Discard draft and reload' }).click(); await done(); assert.equal(await owner.inputValue(), 'Fixture Updated'); checks.push('Conflict requires explicit discard and reload');
    await panel.locator('summary').filter({ hasText: 'Record a completed test' }).click();
    await panel.getByLabel('Outcome', { exact: true }).selectOption('failed'); await panel.getByLabel('Test date and time (UTC)', { exact: true }).fill('2026-01-01T12:30');
    await panel.getByLabel('Candidate SHA-256', { exact: true }).fill('a'.repeat(64));
    await panel.getByLabel('Evidence path', { exact: true }).fill('docs/verification/fixture/result.json');
    await panel.getByLabel('Evidence SHA-256', { exact: true }).fill('b'.repeat(64));
    await panel.getByRole('button', { name: 'Record test reference' }).click(); await done();
    await panel.getByText('Connection: failed', { exact: true }).waitFor(); assert.equal(current('supabase').history[0].data.testedAt, '2026-01-01T12:30:00Z');
    assert.equal(await panel.getByText(/Operator reference, not automatically verified/).count(), 1); checks.push('Failed test stored as dated UTC reference, not connection success');
    await panel.locator('summary').filter({ hasText: 'Record a completed test' }).click();
    await select.selectOption('google'); await done(); assert.equal(await owner.inputValue(), ''); assert.equal(await panel.getByText('No recorded changes or tests.').count(), 1); checks.push('Integration switch loads separate record');
    await select.selectOption('supabase'); await done();
    for (const mode of ['desktop-light', 'mobile-light', 'narrow-light', 'desktop-dark', 'mobile-dark']) {
      await page.setViewportSize({ width: 1440, height: 1000 });
      const theme = page.getByRole('button', { name: mode.endsWith('dark') ? 'Use dark appearance' : 'Use light appearance', exact: true }); if (await theme.count()) await theme.click();
      const width = mode.startsWith('narrow') ? 320 : mode.startsWith('mobile') ? 390 : 1440;
      await page.setViewportSize({ width, height: mode.startsWith('desktop') ? 1000 : 844 });
      await panel.evaluate(async node => { document.activeElement?.blur(); node.scrollIntoView({ block: 'start', behavior: 'instant' }); await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
      await panel.getByRole('heading', { name: 'Integration records', exact: true }).scrollIntoViewIfNeeded();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, mode);
      const headingY = (await panel.getByRole('heading', { name: 'Integration records', exact: true }).boundingBox()).y;
      assert.ok(headingY >= 0, `${mode} heading visible`);
      const controls = await panel.locator('input:visible,select:visible,button:visible').evaluateAll(nodes => nodes.map(node => ({ width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height })));
      assert.ok(controls.every(rect => rect.height >= 44 && rect.width <= width), mode);
      await page.screenshot({ path: path.join(output, `${mode}.png`) });
      const summary = panel.locator('summary').filter({ hasText: 'Record a completed test' }); await summary.focus(); await page.keyboard.press('Enter');
      await summary.evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${mode} test form`);
      await page.screenshot({ path: path.join(output, `${mode}-test.png`) }); await summary.click();
      screens.push({ mode, width, overflow: false, minimumControlHeight: 44, keyboard: true });
    }
    checks.push('Five responsive theme/width combinations, test form and keyboard verified');
    await page.setViewportSize({ width: 1440, height: 1000 });
    profile.role = 'admin'; await open(); await done(); assert.equal(await owner.isDisabled(), true); assert.equal(await save.isDisabled(), true); checks.push('Read-only role in actual UI');
    profile.role = 'super_admin'; wrongScope = true; await open(); await done(); assert.equal(await owner.isDisabled(), true); await panel.getByText(/could not be read or confirmed safely/).waitFor(); checks.push('Wrong-environment response is not rendered');
    assert.equal(await page.getByText('internal diagnostic must not be shown').count(), 0); assert.deepEqual(errors, []);
    const sources = ['apps/web/app/admin/IntegrationAssurance.tsx', 'apps/web/app/admin/integrationAssuranceEditor.ts', 'apps/web/app/admin/IntegrationOverview.module.css', 'apps/web/app/admin/ProviderIntegrations.tsx', 'apps/web/app/admin/ReleaseSettings.tsx', 'apps/web/app/admin/page.tsx'].map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));
    fs.writeFileSync(path.join(output, 'browser.json'), JSON.stringify({ ok: true, checks, screens, sources, writes: requests.filter(x => x.write).length, errors, scope: 'Actual local admin with fully intercepted HTTP fixtures. No live Auth, Supabase writes or physical device acceptance.' }, null, 2));
    console.log(JSON.stringify({ ok: true, checks: checks.length, screens: screens.length }));
  } catch (error) {
    if (page) { await page.screenshot({ path: path.join(output, 'failed.png') }).catch(() => {}); fs.writeFileSync(path.join(output, 'failed.json'), JSON.stringify({ message: error.message, errors, body: (await page.locator('body').innerText().catch(() => '')).slice(-15000) }, null, 2)); }
    throw error;
  } finally { releaseWrite?.(); await context.close(); await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
