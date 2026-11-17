const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));
const origin = process.env.ADMIN_LOCAL_UI_URL || 'http://127.0.0.1:3012';
assert.equal(new URL(origin).hostname, '127.0.0.1');
const output = path.resolve(process.env.ADMIN_PASSWORD_AUTH_OUTPUT || 'docs/verification/admin-password-auth-2026-10-05/browser');
const project = 'jajzwkfwuoxkvisvznet';
const userId = '10000000-0000-4000-8000-000000000001';
const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.invalid', factors: [], app_metadata: {}, user_metadata: {} };
const profile = { user_id: userId, id: userId, display_name: 'Password-only fixture', role: 'super_admin', status: 'active', deleted_at: null, is_synthetic_user: false };
const token = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: userId, role: 'authenticated', aal: 'aal1', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.invalid-fixture-signature`;

async function main() {
  fs.mkdirSync(output, { recursive: true });
  assert.ok(!fs.existsSync(path.join(output, 'acceptance.json')), 'Preserve previous evidence');
  const browser = await chromium.launch({ headless: true });
  const report = { checkedAt: new Date().toISOString(), origin, scope: 'Isolated browser with intercepted Auth/REST fixtures, not a live admin login', results: [], errors: [], mfaRequests: [], externalRequests: [], ok: false };
  try {
    const scenarios = [
      { name: 'super-admin', patch: {}, allowed: true },
      { name: 'admin', patch: { role: 'admin' }, allowed: true },
      { name: 'ordinary-user', patch: { role: 'member' } },
      { name: 'suspended', patch: { status: 'suspended' } },
      { name: 'deleted', patch: { deleted_at: '2026-10-05T00:00:00Z' } },
      { name: 'synthetic', patch: { is_synthetic_user: true } },
      { name: 'invalid-password', invalidPassword: true },
      { name: 'expired-session', expired: true },
    ];
    for (const scenario of scenarios) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
      const requests = [];
      const activeProfile = { ...profile, ...scenario.patch };
      const session = { access_token: token, refresh_token: 'invalid-fixture-refresh', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user };
      await context.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin === origin && request.method() === 'GET') return route.continue();
        if (url.hostname !== `${project}.supabase.co`) {
          report.externalRequests.push({ origin: url.origin, path: url.pathname }); return route.abort();
        }
        requests.push(url.pathname);
        if (url.pathname.includes('/factors') || url.pathname.includes('/challenge')) report.mfaRequests.push(url.pathname);
        const respond = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        if (url.pathname === '/auth/v1/token') {
          assert.equal(request.postDataJSON().email, user.email);
          assert.equal(request.postDataJSON().password, 'Fixture-password-only-123');
          return scenario.invalidPassword ? respond({ code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400) : respond(session);
        }
        if (url.pathname === '/auth/v1/user') return scenario.expired ? respond({ code: 'bad_jwt', msg: 'JWT expired' }, 401) : respond(user);
        if (url.pathname === '/auth/v1/logout') return respond({});
        if (url.pathname === '/rest/v1/rpc/admin_profiles') return respond(request.postDataJSON()?.target_user_id ? activeProfile : [activeProfile]);
        if (url.pathname === '/rest/v1/profiles') return respond([activeProfile]);
        return respond([]);
      });
      if (scenario.expired) await context.addInitScript(({ project, session }) => sessionStorage.setItem(`sb-${project}-auth-token`, JSON.stringify(session)), { project, session });
      const page = await context.newPage();
      page.on('pageerror', error => report.errors.push({ scenario: scenario.name, message: error.message }));
      await page.goto(`${origin}/admin`, { waitUntil: 'networkidle', timeout: 120000 });
      await page.getByRole('heading', { name: 'Admin Dashboard', exact: true }).waitFor();
      assert.equal(await page.locator('.admin-mfa-gate').count(), 0);
      if (!scenario.expired) {
        await page.locator('input[type="email"]').fill(user.email);
        await page.locator('input[type="password"]').fill('Fixture-password-only-123');
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
      }
      if (scenario.allowed) {
        await page.getByRole('navigation', { name: 'Admin sections' }).waitFor({ timeout: 30000 });
        assert.ok(requests.includes('/auth/v1/user'));
        assert.ok(requests.includes('/rest/v1/rpc/admin_profiles'));
        if (scenario.name === 'super-admin') await page.screenshot({ path: path.join(output, 'password-session-dashboard.png'), fullPage: false });
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await page.getByRole('heading', { name: 'Admin Dashboard', exact: true }).waitFor();
        assert.equal(await page.evaluate(project => sessionStorage.getItem(`sb-${project}-auth-token`), project), null);
      } else {
        if (!scenario.expired) await page.getByText(scenario.invalidPassword ? 'Invalid login credentials' : 'This account does not have active administrator access.', { exact: true }).waitFor();
        assert.equal(await page.getByRole('navigation', { name: 'Admin sections' }).count(), 0);
        const adminReads = requests.filter(url => url.startsWith('/rest/') && url !== '/rest/v1/rpc/admin_profiles');
        assert.deepEqual(adminReads, []);
      }
      if (scenario.name === 'super-admin') {
        for (const size of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }, { width: 320, height: 740 }]) {
          await page.setViewportSize(size);
          await page.getByText('Sign in with your administrator email and password.', { exact: true }).waitFor();
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
          await page.screenshot({ path: path.join(output, `login-${size.width}.png`), fullPage: true });
        }
      }
      report.results.push({ scenario: scenario.name, status: 'PASS', passwordOnlyAdminAllowed: !!scenario.allowed, logoutChecked: !!scenario.allowed });
      await context.close();
    }
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.mfaRequests, []);
    assert.deepEqual(report.externalRequests, []);
    report.ok = true;
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(output, 'acceptance.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify(report));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
