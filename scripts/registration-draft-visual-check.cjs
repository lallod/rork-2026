const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.env.DRAFT_DIST || 'tmp/registration-draft-export-2026-09-27');
const output = path.resolve(root, process.env.DRAFT_OUTPUT || 'tmp/registration-draft-mobile-2026-09-27');
const project = 'jajzwkfwuoxkvisvznet', owner = '00000000-0000-4000-8000-000000009001';
const draftKey = `kurdlove.authRegistrationDraft.v2:${encodeURIComponent(`https://${project}.supabase.co`)}`;
const legacyKey = 'kurdlove.authRegistrationDraft';
function contrast(foreground, background) {
  const luminance = value => value.match(/[\d.]+/g).slice(0, 3).map(Number).map(n => {
    const s = n / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, n, index) => sum + n * [0.2126, 0.7152, 0.0722][index], 0);
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((request, response) => {
  const target = path.resolve(dist, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  if (!target.startsWith(dist + path.sep) && target !== dist) { response.writeHead(403).end(); return; }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream'); fs.createReadStream(file).pipe(response);
});
async function check(origin, engine, width, height, language, theme, large = false) {
  const name = `${engine}-${width}x${height}-${language}-${theme}${large ? '-large' : ''}`, errors = [], unexpected = [], consoleErrors = [];
  const browser = await (engine === 'webkit' ? webkit : chromium).launch(); let page;
  const user = { id: owner, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.invalid' };
  const profile = { user_id: owner, display_name: 'Local fixture', birthday: '1995-01-01', gender: 'female', role: 'member', status: 'active',
    bio: 'Local fixture only.', about: 'This is an isolated browser fixture.', deleted_at: null, completion_score: 100, profile_completed_at: '2026-09-01T12:00:00Z' };
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.routeWebSocket('**/*', socket => socket.close());
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url()), method = req.method();
      if (url.origin === origin && method === 'GET') return route.continue();
      if (url.hostname === 'kurdlove-public.pages.dev' && method === 'GET') return route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Isolated public document</h1>' });
      if (url.hostname !== `${project}.supabase.co`) return route.abort();
      const reads = ['my_legal_consent_status', 'get_my_private_profile', 'profile_active_interests', 'public_profile_locations',
        'public_profile_ages', 'public_profile_culture', 'public_profile_dating', 'beta_synthetic_dating_profiles',
        'beta_synthetic_public_activities', 'beta_synthetic_profile_engagement', 'beta_synthetic_saved_items',
        'beta_synthetic_user_activity_ids', 'beta_synthetic_user_profile_ids', 'media_feature_enabled'];
      if (method !== 'GET' && !reads.some(id => url.pathname.endsWith('/rpc/' + id))) {
        unexpected.push({ method, path: url.pathname }); return route.abort();
      }
      let data = [];
      if (url.pathname === '/auth/v1/user') data = user;
      else if (url.pathname.endsWith('/rpc/my_legal_consent_status')) data = { requires_consent: false };
      else if (url.pathname.endsWith('/rpc/get_my_private_profile')) data = profile;
      else if (url.pathname === '/rest/v1/profiles') data = [profile];
      else if (url.pathname === '/rest/v1/user_settings') data = [{ user_id: owner, app_language: language }];
      else if (url.pathname.endsWith('/rpc/media_feature_enabled')) data = false;
      if ((req.headers().accept || '').includes('vnd.pgrst.object') && Array.isArray(data)) data = data[0] || null;
      return route.fulfill({ status: 200, json: data });
    });
    await context.addInitScript(({ language, theme, draftKey, legacyKey }) => {
      if (localStorage.getItem('draft-fixture-seeded')) return;
      localStorage.setItem('app_language', language); localStorage.setItem('app_theme', theme);
      localStorage.setItem(draftKey, '{broken');
      localStorage.setItem(legacyKey, JSON.stringify({ displayName: 'Legacy private name', acceptedLegalPolicies: true }));
      localStorage.setItem('draft-fixture-seeded', 'true');
    }, { language, theme, draftKey, legacyKey });
    page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
    const goto = route => page.goto(origin + route, { waitUntil: 'domcontentloaded' });
    const stored = () => page.evaluate(key => localStorage.getItem(key), draftKey);
    const capture = async (stage, target) => {
      if (large) await page.evaluate(() => {
        for (const element of document.querySelectorAll('div, span, input')) {
          if (element.dataset.draftLarge || (!element.matches('input') && ![...element.childNodes].some(node => node.nodeType === 3 && node.textContent.trim()))) continue;
          const style = getComputedStyle(element), size = parseFloat(style.fontSize), line = parseFloat(style.lineHeight);
          element.style.fontSize = `${size * 1.5}px`; if (line) element.style.lineHeight = `${line * 1.5}px`;
          element.dataset.draftLarge = 'true';
        }
      });
      if (target) await page.getByTestId(target).scrollIntoViewIfNeeded();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: path.join(output, `${name}-${stage}.png`) });
    };
    await goto('/auth?mode=register');
    const warning = page.getByTestId('auth-draft-warning');
    await expect(warning).toBeVisible({ timeout: 30000 }); await expect(warning).toHaveAttribute('role', 'alert');
    await page.getByTestId('auth-accept-core-policies').click();
    await capture('corrupt-draft', 'auth-draft-warning');
    await page.waitForTimeout(600); assert.equal(await stored(), '{broken');
    if (language === 'ckb') assert.doesNotMatch(await warning.innerText(), /Your registration/);

    await page.getByTestId('auth-accept-sensitive-data').click();
    await page.getByTestId('auth-register-email-start').click();
    await page.getByTestId('auth-display-name').fill('Keep my current name');
    await page.getByTestId('registration-draft-open').click();
    await expect(page.getByTestId('registration-draft-confirm')).toBeVisible();
    await expect(page.getByTestId('registration-draft-saved-at')).toHaveCount(0);
    assert.doesNotMatch(await page.getByTestId('registration-draft-review').innerText(), /Legacy private name/);
    if (language === 'ckb') assert.doesNotMatch(await page.getByTestId('registration-draft-review').innerText(), /saved registration|Current form|Keep draft/);
    await capture('damaged-review', 'registration-draft-confirm');
    for (const id of ['registration-draft-cancel', 'registration-draft-confirm']) {
      const box = await page.getByTestId(id).boundingBox(); assert.ok(box.height >= 48 && box.x >= 0 && box.x + box.width <= width + 1);
      const icon = await page.getByTestId(id).locator('svg').boundingBox(); assert.ok(icon.width >= 18 && icon.height >= 18, 'Action icon must not shrink beside large text');
    }
    await page.getByTestId('registration-draft-cancel').click(); assert.equal(await stored(), '{broken');
    await page.getByTestId('registration-draft-open').click();
    // Leaving registration expires its confirmation even though the auth screen stays mounted.
    await page.getByTestId('auth-open-login').click();
    await expect(page.getByTestId('registration-draft-confirm')).toHaveCount(0);
    await page.getByTestId('auth-forgot-password').click();
    await expect(page.getByTestId('registration-draft-cleanup')).toHaveCount(0);
    await page.getByTestId('auth-recovery-back').click();
    await page.getByTestId('auth-open-register').click();
    await expect(page.getByTestId('auth-accept-core-policies')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('auth-accept-sensitive-data')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('auth-register-email-start').click();
    await expect(page.getByTestId('auth-display-name')).toHaveValue('Keep my current name');
    await page.getByTestId('registration-draft-open').click(); await page.getByTestId('registration-draft-confirm').click();
    await expect.poll(async () => { const raw = await stored(); return raw === '{broken' ? 'pending' : JSON.parse(raw).draft; }).toBe(null);
    const resetId = JSON.parse(await stored()).resetId; assert.match(resetId, /^[0-9a-f-]{36}$/i);
    await expect(page.getByTestId('auth-display-name')).toHaveValue('Keep my current name');
    await page.getByTestId('auth-display-name').fill('Current text still unsaved');
    await page.waitForTimeout(600); assert.equal(JSON.parse(await stored()).draft, null);
    await capture('damaged-cleared', 'auth-draft-warning');
    await page.reload();
    const legacy = page.getByTestId('auth-legacy-draft-notice'); await expect(legacy).toBeVisible();
    const paint = await legacy.evaluate(node => {
      let parent = node.parentElement;
      while (parent && getComputedStyle(parent).backgroundColor === 'rgba(0, 0, 0, 0)') parent = parent.parentElement;
      return { foreground: getComputedStyle(node).color, background: getComputedStyle(parent).backgroundColor };
    });
    assert.ok(contrast(paint.foreground, paint.background) >= 4.5, `Draft notice contrast: ${JSON.stringify(paint)}`);
    await expect(page.getByTestId('auth-accept-core-policies')).toHaveAttribute('aria-checked', 'false');
    if (language === 'ckb') assert.doesNotMatch(await legacy.innerText(), /An older registration/);
    await page.getByTestId('auth-accept-core-policies').click();
    await expect.poll(async () => JSON.parse(await stored() || '{}').draft?.acceptedLegalPolicies).toBe(true);
    assert.equal(JSON.parse(await stored()).resetId, resetId);
    assert.doesNotMatch(await stored(), /Legacy private name/);
    await page.reload(); await expect(page.getByTestId('auth-accept-core-policies')).toHaveAttribute('aria-checked', 'true');
    await capture('legacy-notice', 'auth-legacy-draft-notice');

    const other = await context.newPage(); other.on('pageerror', error => errors.push(error.message));
    await other.goto(origin + '/auth?mode=register');
    await expect(other.getByTestId('auth-accept-core-policies')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('auth-accept-core-policies').click();
    await expect.poll(async () => JSON.parse(await stored()).draft.acceptedLegalPolicies).toBe(false);
    const beforeConflict = await stored();
    await other.getByTestId('auth-accept-sensitive-data').click();
    await expect(other.getByTestId('auth-draft-warning')).toBeVisible();
    assert.equal(await stored(), beforeConflict);
    await other.getByTestId('auth-draft-warning').scrollIntoViewIfNeeded();
    await other.screenshot({ path: path.join(output, `${name}-other-tab-conflict.png`) });
    await other.getByTestId('registration-draft-open').click();
    await expect(other.getByTestId('registration-draft-saved-at')).toBeVisible();
    await page.getByTestId('auth-accept-core-policies').click();
    await expect.poll(async () => JSON.parse(await stored()).draft.acceptedLegalPolicies).toBe(true);
    const newer = await stored();
    await other.getByTestId('registration-draft-confirm').click();
    await expect(other.getByTestId('registration-draft-notice')).toHaveAttribute('role', 'alert');
    assert.equal(await stored(), newer);
    await other.getByTestId('registration-draft-open').click(); await other.getByTestId('registration-draft-cancel').click();
    assert.equal(await stored(), newer); await other.close();

    const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: owner, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.local-fixture-not-a-signature`;
    await page.evaluate(({ project, token, user }) => {
      localStorage.setItem(`sb-${project}-auth-token`, JSON.stringify({ access_token: token, refresh_token: 'not-real', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }));
    }, { project, token, user });
    for (const [section, destination] of [['legal', '/legal'], ['privacy', '/privacy'], ['privacy-policy', '/privacy'], ['terms', '/terms'], ['guidelines', '/community-guidelines'], ['help', '/support'], ['delete-account', '/account-deletion']]) {
      await goto('/settings-detail?section=' + section);
      const link = page.getByTestId('settings-detail-public-policy-link');
      await expect(link).toBeVisible({ timeout: 30000 });
      await expect(link).toHaveAttribute('href', 'https://kurdlove-public.pages.dev' + destination);
      await capture('settings-' + section, 'settings-detail-public-policy-link');
      const box = await link.boundingBox(); assert.ok(box.height >= 48 && box.x >= 0 && box.x + box.width <= width + 1);
      const opened = context.waitForEvent('page'); await link.click(); const popup = await opened;
      await popup.waitForLoadState('domcontentloaded');
      assert.equal(await popup.evaluate(() => window.opener), null); assert.equal(await popup.evaluate(() => document.referrer), '');
      await popup.close(); await expect(page).toHaveURL(origin + '/settings-detail?section=' + section);
    }
    assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
    assert.equal(await stored(), newer);
    assert.ok(await page.evaluate(key => localStorage.getItem(key), legacyKey));
    return { name, status: 'PASS', damagedDiscard: true, currentFormPreserved: true, staleConfirmationBlocked: true, settingsDocuments: 7, realWrites: 0 };
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(output, name + '-failure.png') });
    return { name, status: 'FAIL', detail: error.message, url: page?.url(), errors, unexpected, consoleErrors };
  } finally { await browser.close(); }
}
async function main() {
  fs.mkdirSync(output, { recursive: true }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`, results = [];
  try {
    for (const config of [['webkit', 390, 844, 'en', 'kurdlove'], ['webkit', 390, 844, 'ckb', 'midnight'],
      ['chromium', 320, 568, 'ckb', 'kurdlove'], ['chromium', 393, 851, 'en', 'midnight'], ['webkit', 844, 390, 'ckb', 'kurdlove'],
      ['chromium', 320, 568, 'ckb', 'midnight', true]]) {
      const result = await check(origin, ...config); results.push(result); console.log(JSON.stringify(result));
      if (process.env.DRAFT_FIRST_ONLY === 'true') break;
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
  if (results.some(item => item.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
