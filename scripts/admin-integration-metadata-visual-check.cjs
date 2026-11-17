const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { providerDefaults } = loadSource('apps/web/app/admin/providerMetadata.ts', { globals: { URL } });
const origin = process.env.ADMIN_LOCAL_UI_URL || 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)) throw new Error('Local preview only');
const output = path.resolve('docs/verification/c01-integrations-2026-10-04');
const project = 'jajzwkfwuoxkvisvznet', userId = '10000000-0000-4000-8000-000000000001';
const profile = { user_id: userId, id: userId, display_name: 'Local UI fixture', role: 'super_admin', status: 'active', is_synthetic_user: false, deleted_at: null };
const record = { ...providerDefaults, environment: 'production', updated_at: '2026-10-04T12:00:00Z', created_at: '2026-08-01T12:00:00Z', updated_by: userId,
  google_web_client_id: 'fixture.apps.googleusercontent.com', google_status: 'verified', google_supabase_provider_configured: true,
  apple_status: 'verified', payment_status: 'verified', store_products_configured: true, receipt_lifecycle_verified: true, payment_webhook_secret_configured: true, notes: 'Existing metadata note' };
const release = { environment: 'production', release_stage: 'internal', legal_entity_name: null, legal_country: null, support_email: null, public_origin: null, primary_locale: 'en-US', public_locales: ['en-US'], app_version: '1.0.0', ios_bundle_id: 'com.kurdlove.app', ios_build_number: null, ios_build_id: null, ios_build_status: 'not_started', android_package_name: 'com.kurdlove.app', android_version_code: null, android_build_id: null, android_build_status: 'not_started', release_commit_sha: null, notes: '', updated_at: '2026-10-04T12:00:00Z' };
async function main() {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = [], writes = [], reads = [], results = [];
  let page, releaseWrite, failLoad = true, failSave = true;
  try {
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') return route.continue();
      if (url.hostname !== `${project}.supabase.co`) return route.abort();
      let payload = [];
      if (url.pathname === '/auth/v1/user') payload = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.invalid', factors: [] };
      else if (url.pathname === '/rest/v1/rpc/admin_profiles') payload = request.postDataJSON()?.target_user_id ? profile : [profile];
      else if (url.pathname === '/rest/v1/profiles') payload = [profile];
      else if (url.pathname === '/rest/v1/release_settings') payload = release;
      else if (url.pathname === '/rest/v1/release_provider_settings') {
        reads.push(url.searchParams.get('select'));
        if (failLoad) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'fixture internal details not for display' }) });
        payload = record;
      } else if (url.pathname === '/rest/v1/rpc/admin_update_release_provider_settings') {
        const args = request.postDataJSON(); writes.push(args);
        if (failSave) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'fixture save rejected' }) });
        await new Promise(resolve => { releaseWrite = resolve; });
        Object.assign(record, args.payload, { updated_at: '2026-10-04T13:00:00Z' }); payload = record;
      } else if (url.pathname.startsWith('/functions/')) payload = { data: [], ok: true };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
    });
    const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: userId, aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3600, aud: 'authenticated' })).toString('base64url')}.${Buffer.from('invalid-fixture-signature').toString('base64url')}`;
    await context.addInitScript(({ project, token, userId }) => {
      sessionStorage.setItem(`sb-${project}-auth-token`, JSON.stringify({ access_token: token, refresh_token: 'invalid-fixture-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: userId, email: 'fixture@example.invalid', factors: [] } }));
      window.fixtureCopies = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { if (window.fixtureClipboardDenied) throw new Error('Denied'); window.fixtureCopies.push(value); } } });
    }, { project, token, userId });
    page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    async function openSettings() {
      await page.goto(`${origin}/admin`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      const nav = page.getByRole('navigation', { name: 'Admin sections' }); await nav.waitFor({ timeout: 60000 });
      await nav.getByRole('button', { name: 'Launch Center', exact: true }).click();
      await page.getByRole('button', { name: 'Open integration setup', exact: true }).click();
      await page.getByRole('region', { name: 'Integration setup overview' }).waitFor();
    }
    await openSettings();
    const providers = page.getByRole('region', { name: 'Provider integrations', exact: true });
    const overview = page.getByRole('region', { name: 'Integration setup overview' });
    const refresh = providers.getByRole('button', { name: 'Refresh provider metadata' });
    await providers.getByText(/could not be loaded safely/).waitFor();
    assert.equal(await overview.locator('[data-integration-id]').count(), 9);
    failLoad = false; await refresh.click();
    await page.waitForFunction(() => !document.body.innerText.includes('Loading provider setup...'));
    const google = overview.locator('[data-integration-id="google"]'); await google.locator(':scope > summary').click();
    await google.getByText('1 / 3 identifiers saved', { exact: true }).waitFor();
    assert.equal(await google.getByText('Not evidenced here', { exact: true }).count(), 2);
    assert.ok((await google.innerText()).includes('operator status: verified (not test proof)'));
    const supabase = overview.locator('[data-integration-id="supabase"]'); await supabase.locator(':scope > summary').click();
    assert.equal(await supabase.getByRole('link', { name: 'Open provider' }).getAttribute('href'), `https://supabase.com/dashboard/project/${project}`);
    await supabase.locator(':scope > summary').click();
    await overview.getByRole('searchbox').fill('PUSH_DELIVERY_SECRET'); assert.equal(await overview.locator('[data-integration-id]').count(), 1);
    await overview.getByRole('searchbox').fill('no-such-integration'); await overview.getByText('No integrations match this search.').waitFor();
    await overview.getByRole('searchbox').fill('');
    const editor = providers.locator('details').filter({ has: page.locator('summary', { hasText: 'Public identifier form:' }) });
    await editor.locator('summary').first().click();
    const notes = editor.getByRole('textbox', { name: 'Operator notes, no passwords or secrets' });
    const save = editor.getByRole('button', { name: 'Save provider setup' });
    const copy = editor.getByRole('button', { name: 'Copy non-secret build values' });
    assert.equal(await notes.inputValue(), 'Existing metadata note');
    await copy.click();
    const copied = await page.evaluate(() => window.fixtureCopies[0]);
    assert.match(copied, /EXPO_PUBLIC_PAYMENTS_ENABLED=false/); assert.match(copied, /EXPO_PUBLIC_APPLE_SIGN_IN_ENABLED=false/); assert.ok(!copied.includes('Existing metadata note'));
    await notes.fill('sk_fixtureCredentialOnly'); assert.equal(await save.isDisabled(), true); assert.equal(await copy.isDisabled(), true);
    await notes.fill('Changed metadata note'); await save.click();
    await providers.getByText(/Could not confirm the provider save/).waitFor();
    assert.equal(await notes.inputValue(), 'Changed metadata note'); assert.equal(await save.isEnabled(), true);
    assert.deepEqual(writes[0], { payload: { notes: 'Changed metadata note' } });
    failSave = false; await save.click();
    while (!releaseWrite) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(await notes.isDisabled(), true); assert.equal(await copy.isDisabled(), true); assert.equal(await refresh.isDisabled(), true);
    releaseWrite(); releaseWrite = null;
    await providers.getByText('Provider setup saved to the audit log. This is not a connection test.', { exact: true }).waitFor();
    assert.equal(await notes.inputValue(), 'Changed metadata note'); assert.equal(await save.isDisabled(), true);
    await page.evaluate(() => { window.fixtureClipboardDenied = true; }); await copy.click();
    await providers.getByText(/Could not copy the saved public build values/).waitFor();
    await page.evaluate(() => { window.fixtureClipboardDenied = false; });
    await editor.locator('summary').first().click();
    await refresh.click(); await page.waitForFunction(() => !document.body.innerText.includes('Loading provider setup...'));
    for (const mode of ['desktop-light', 'mobile-light', 'desktop-dark', 'mobile-dark']) {
      await page.setViewportSize({ width: 1440, height: 1000 });
      const toggle = page.getByRole('button', { name: mode.endsWith('dark') ? 'Use dark appearance' : 'Use light appearance', exact: true });
      if (await toggle.count()) await toggle.click();
      await page.setViewportSize(mode.startsWith('mobile') ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
      const item = overview.locator('[data-integration-id="google"]');
      if (await item.getAttribute('open') !== null) await item.locator(':scope > summary').click();
      await overview.evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, mode);
      assert.ok((await overview.boundingBox()).y >= 70, 'Integration heading clears the sticky toolbar');
      await page.screenshot({ path: path.join(output, `${mode}.png`) });
      await item.locator(':scope > summary').focus(); await page.keyboard.press('Enter'); assert.equal(await item.getAttribute('open'), '');
      await item.evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${mode} detail`);
      await page.screenshot({ path: path.join(output, `${mode}-detail.png`) });
      await editor.locator('summary').first().click();
      await editor.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${mode} public editor`);
      await page.screenshot({ path: path.join(output, `${mode}-editor.png`) });
      await editor.locator('summary').first().click();
      results.push({ mode, overflow: false, editorOverflow: false, keyboard: 'PASS', stickyHeading: 'PASS' });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    profile.role = 'admin'; await openSettings(); await editor.locator('summary').first().click();
    assert.equal(await save.isDisabled(), true); assert.equal(await notes.isDisabled(), true);
    assert.equal(writes.length, 2); assert.ok(reads.every(select => !select.includes('*') && !select.includes('updated_by')));
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'visual.json'), JSON.stringify({ passed: true, scope: 'Actual local admin with fully intercepted synthetic HTTP data. No backend or real account changes.', results, checks: ['Nine guides', 'Load failure/retry', 'Correct staging portal', 'Search', 'No false verification', 'Safe export', 'Unsafe input rejected', 'Failed save retains draft', 'Only changed permitted fields sent', 'Pending edits disabled', 'Clipboard denial handled', 'Read-only role', 'Keyboard', 'No horizontal overflow'], writes: writes.length, errors }, null, 2));
    console.log(JSON.stringify({ passed: true, modes: results.length, output }));
  } catch (error) {
    if (page) { await page.screenshot({ path: path.join(output, 'failed.png') }); fs.writeFileSync(path.join(output, 'failed.json'), JSON.stringify({ message: error.message, errors, body: (await page.locator('body').innerText()).slice(-10000) }, null, 2)); }
    throw error;
  } finally { releaseWrite?.(); await context.close(); await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
