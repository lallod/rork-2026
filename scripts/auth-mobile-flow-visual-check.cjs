const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.env.AUTH_DIST || 'tmp/auth-mobile-final-export-2026-09-27');
const output = path.resolve(root, process.env.AUTH_OUTPUT || 'tmp/auth-mobile-final-2026-09-27');
const baseline = process.env.AUTH_BASELINE === 'true';
const project = 'jajzwkfwuoxkvisvznet', owner = '00000000-0000-4000-8000-000000009001';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((request, response) => {
  const target = path.resolve(dist, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  if (!target.startsWith(dist + path.sep) && target !== dist) { response.writeHead(403).end(); return; }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(response);
});
async function enlarge(page) {
  await page.evaluate(() => {
    for (const element of document.querySelectorAll('div, span, input')) {
      if (element.dataset.large || (!element.matches('input') && ![...element.childNodes].some(node => node.nodeType === 3 && node.textContent.trim()))) continue;
      const style = getComputedStyle(element), size = parseFloat(style.fontSize), line = parseFloat(style.lineHeight);
      element.style.fontSize = `${size * 1.5}px`;
      if (line) element.style.lineHeight = `${line * 1.5}px`;
      element.dataset.large = 'true';
    }
  });
}
async function check(origin, engine, width, height, language, theme, large = false) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch();
  const name = `${engine}-${width}x${height}-${language}-${theme}${large ? '-large' : ''}`;
  const errors = [], unexpected = [], mutations = [];
  let page;
  const user = { id: owner, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.invalid' };
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.routeWebSocket('**/*', socket => socket.close());
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url()), method = req.method();
      if (url.origin === origin && method === 'GET') return route.continue();
      if (url.hostname === 'kurdlove-public.pages.dev' && method === 'GET') return route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Isolated public document</h1>' });
      if (url.hostname !== `${project}.supabase.co`) return route.abort();
      if (url.pathname === '/auth/v1/signup' || url.pathname === '/auth/v1/token' || url.pathname === '/auth/v1/recover') {
        mutations.push(url.pathname);
        return route.fulfill({ status: 400, json: { code: 'fixture_rejected', message: 'Registration is temporarily unavailable.' } });
      }
      if (url.pathname.endsWith('/rpc/accept_current_legal_policies')) {
        mutations.push('consent');
        return route.fulfill({ status: 503, json: { message: 'Could not save your consent.' } });
      }
      const readRpc = ['my_legal_consent_status', 'get_my_private_profile', 'profile_active_interests',
        'public_profile_locations', 'public_profile_ages', 'public_profile_culture', 'public_profile_dating',
        'beta_synthetic_dating_profiles', 'beta_synthetic_public_activities', 'beta_synthetic_profile_engagement',
        'beta_synthetic_saved_items', 'beta_synthetic_user_activity_ids', 'beta_synthetic_user_profile_ids', 'media_feature_enabled'];
      if (method !== 'GET' && !readRpc.some(name => url.pathname.endsWith('/rpc/' + name))) {
        unexpected.push({ method, path: url.pathname }); return route.abort();
      }
      let data = [];
      if (url.pathname === '/auth/v1/user') data = user;
      else if (url.pathname.endsWith('/rpc/my_legal_consent_status')) data = { requires_consent: true };
      else if (url.pathname.endsWith('/rpc/get_my_private_profile') || url.pathname === '/rest/v1/profiles') {
        data = [{ user_id: owner, display_name: 'Fixture', birthday: '1995-01-01', gender: 'female', role: 'member', status: 'active', profile_completed_at: '2026-09-01', completion_score: 100 }];
      }
      if ((req.headers().accept || '').includes('vnd.pgrst.object') && Array.isArray(data)) data = data[0] || null;
      return route.fulfill({ status: 200, json: data });
    });
    await context.addInitScript(({ language, theme }) => {
      localStorage.setItem('app_language', language); localStorage.setItem('app_theme', theme);
    }, { language, theme });
    page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    const goto = route => page.goto(origin + route, { waitUntil: 'domcontentloaded' });
    const capture = async (stage, target) => {
      if (large) await enlarge(page);
      if (target) await page.getByTestId(target).scrollIntoViewIfNeeded();
      if (baseline) await expect.poll(() => page.evaluate(() => document.getAnimations()
        .filter(animation => animation.playState === 'running' && Number.isFinite(animation.effect.getTiming().iterations)).length)).toBe(0);
      await page.screenshot({ path: path.join(output, `${name}-${stage}.png`) });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    };
    const doc = async (prefix) => {
      const core = prefix === 'auth' ? 'auth-accept-core-policies' : 'legal-consent-core';
      for (const [id, path] of [['terms', '/terms'], ['privacy', '/privacy'], ['guidelines', '/community-guidelines'], ['support', '/support']]) {
        const link = page.getByTestId(prefix + '-document-' + id);
        await expect(link).toHaveAttribute('href', 'https://kurdlove-public.pages.dev' + path);
        const opened = context.waitForEvent('page'); await link.click(); const popup = await opened;
        await popup.waitForLoadState('domcontentloaded');
        assert.equal(await popup.evaluate(() => window.opener), null);
        assert.equal(await popup.evaluate(() => document.referrer), '');
        await popup.close(); await expect(page.getByTestId(core)).toHaveAttribute('aria-checked', 'false');
      }
    };
    await goto('/welcome'); await page.getByTestId('welcome-create-account').click();
    await expect(page.getByTestId('auth-accept-core-policies')).toBeVisible();
    await capture('register');
    if (!baseline) await expect(page.getByTestId('auth-screen')).toHaveCSS('background-color', theme === 'midnight' ? 'rgb(16, 23, 19)' : 'rgb(245, 247, 244)');
    await page.getByTestId('auth-review-policies').click();
    if (!baseline) await doc('auth');
    await page.getByTestId('auth-review-policies').click();
    await expect(page.getByTestId('auth-register-email-start')).toBeDisabled();
    await page.getByTestId('auth-accept-core-policies').click();
    await expect(page.getByTestId('auth-register-email-start')).toBeDisabled();
    await page.getByTestId('auth-accept-sensitive-data').click();
    await page.getByTestId('auth-register-email-start').click();
    await page.getByTestId('auth-display-name').fill('Local fixture');
    await capture('identity', 'auth-register-next-step');
    await page.getByTestId('auth-register-next-step').click();
    await page.getByTestId('auth-birthdate-year').click();
    await capture('birthday');
    if (!baseline) {
      const modal = await page.getByTestId('auth-birthdate-picker').boundingBox();
      assert.ok(modal.y >= 0 && modal.y + modal.height <= height + 1);
      const option = await page.getByTestId('auth-birthdate-year-option-1995').boundingBox();
      assert.ok(option.width >= 48 && option.height >= 48);
    }
    await page.getByTestId('auth-birthdate-year-option-1995').click();
    await page.getByTestId('auth-register-next-step').click();
    await page.getByTestId('auth-email').fill('invalid');
    await page.getByTestId('auth-password').fill('Fixture-Password-42');
    await expect(page.getByTestId('auth-submit')).toBeDisabled();
    await page.getByTestId('auth-email').fill('fixture@example.invalid');
    if (!baseline) {
      await expect(page.getByTestId('auth-email')).toHaveCSS('direction', 'ltr');
      await expect(page.getByTestId('auth-password')).toHaveAttribute('autocomplete', 'new-password');
    }
    await capture('credentials', 'auth-submit');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByText('Registration is temporarily unavailable.', { exact: true })).toBeVisible();
    if (!baseline) await expect(page.getByTestId('auth-status')).toHaveAttribute('role', 'alert');
    await capture('registration-error', 'auth-submit');
    await page.getByTestId('auth-open-login').click();
    await expect(page.getByTestId('auth-password')).toHaveValue('Fixture-Password-42');
    await capture('login', 'auth-submit');
    if (!baseline) {
      await expect(page.getByTestId('auth-password')).toHaveAttribute('autocomplete', 'current-password');
      await page.getByTestId('auth-submit').click();
      await expect(page.getByTestId('auth-status')).toHaveAttribute('role', 'alert');
      await expect(page.getByTestId('auth-submit')).toBeEnabled();
      await capture('login-error', 'auth-submit');
    }
    await page.getByTestId('auth-forgot-password').click();
    await capture('recovery', 'auth-recovery-send');
    if (!baseline) {
      await page.getByTestId('auth-recovery-send').click();
      await expect(page.getByTestId('auth-status')).toHaveAttribute('role', 'alert');
      await expect(page.getByTestId('auth-recovery-send')).toBeEnabled();
      await capture('recovery-error', 'auth-recovery-send');
    }
    await page.getByTestId('auth-recovery-back').click();
    await page.getByTestId('auth-back-welcome').click();
    await expect(page).toHaveURL(origin + '/welcome');

    const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: owner, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.isolated-fixture`;
    await page.evaluate(({ owner, project, token, user }) => {
      localStorage.setItem(`sb-${project}-auth-token`, JSON.stringify({ access_token: token, refresh_token: 'not-real', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }));
    }, { owner, project, token, user });
    await goto('/legal-consent');
    await expect(page.getByTestId('legal-consent-core')).toBeVisible({ timeout: 20000 });
    await capture('consent');
    if (!baseline) await doc('legal');
    await expect(page.getByTestId('legal-consent-submit')).toBeDisabled();
    await page.getByTestId('legal-consent-core').click();
    await expect(page.getByTestId('legal-consent-submit')).toBeDisabled();
    await page.getByTestId('legal-consent-sensitive-data').click();
    await page.getByTestId('legal-consent-submit').click();
    await expect(page.getByTestId('legal-consent-submit')).toBeEnabled();
    await expect(page).toHaveURL(origin + '/legal-consent');
    if (!baseline) await expect(page.getByTestId('legal-consent-status')).toHaveAttribute('role', 'alert');
    await capture('consent-error', 'legal-consent-submit');
    assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
    assert.deepEqual(mutations, baseline ? ['/auth/v1/signup', 'consent'] : ['/auth/v1/signup', '/auth/v1/token', '/auth/v1/recover', 'consent']);
    return { name, status: 'PASS', baseline, interceptedMutations: mutations.length, realWrites: 0 };
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(output, name + '-failure.png') });
    return { name, status: 'FAIL', detail: error.message, errors, unexpected, mutations };
  } finally { await browser.close(); }
}
async function main() {
  fs.mkdirSync(output, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const results = [], origin = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [engine, width, height, large] of [['webkit', 390, 844, false], ['chromium', 320, 568, false], ['webkit', 844, 390, false], ['chromium', 320, 568, true]]) {
      if (process.env.AUTH_WIDTH && width !== Number(process.env.AUTH_WIDTH)) continue;
      for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
        const result = await check(origin, engine, width, height, language, theme, large);
        results.push(result); console.log(JSON.stringify(result));
      }
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
  const status = results.every(result => result.status === 'PASS') ? 'PASS' : 'FAIL';
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ status, results }, null, 2));
  process.exitCode = status === 'PASS' ? 0 : 1;
}
main().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
