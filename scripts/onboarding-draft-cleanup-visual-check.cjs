const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.env.ONBOARDING_DIST || 'tmp/onboarding-cleanup-export-2026-09-27');
const output = path.resolve(root, process.env.ONBOARDING_OUTPUT || 'tmp/onboarding-cleanup-mobile-2026-09-27');
const project = 'jajzwkfwuoxkvisvznet', owner = '00000000-0000-4000-8000-000000009001';
const scope = encodeURIComponent(JSON.stringify([`https://${project}.supabase.co`, 'live', owner]));
const draftKey = 'kurdlove.onboardingDraft.v2:' + scope, markerKey = 'kurdlove.onboardingDraft.deleted.v1:' + scope;
const legacyKey = 'kurdlove.onboardingDraft.' + owner;
const original = JSON.stringify({ version: 2, project: `https://${project}.supabase.co`, mode: 'live', owner, revision: 1,
  draft: { activeStep: 3, updatedAt: '2026-09-27T12:00:00Z', fields: { bio: 'PRIVATE TEST DRAFT', aboutMe: 'Private test-only introduction.' } } });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((request, response) => {
  const target = path.resolve(dist, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  if (!target.startsWith(dist + path.sep) && target !== dist) { response.writeHead(403).end(); return; }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream'); fs.createReadStream(file).pipe(response);
});
async function check(origin, engine, width, height, language, theme) {
  const name = `${engine}-${width}x${height}-${language}-${theme}`, errors = [], unexpected = [];
  const browser = await (engine === 'webkit' ? webkit : chromium).launch(); let page;
  const user = { id: owner, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.invalid' };
  const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: owner, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.local-fixture-not-a-signature`;
  const profile = { user_id: owner, display_name: 'Local fixture', birthday: '1995-01-01', gender: 'female', role: 'member', status: 'active',
    bio: 'Saved profile', about: 'Saved profile introduction.', deleted_at: null, completion_score: 100, profile_completed_at: '2026-09-01T12:00:00Z' };
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.routeWebSocket('**/*', socket => socket.close());
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url()), method = req.method();
      if (url.origin === origin && method === 'GET') return route.continue();
      if (url.hostname !== `${project}.supabase.co`) return route.abort();
      const reads = ['my_legal_consent_status', 'get_my_private_profile', 'profile_active_interests', 'public_profile_locations',
        'public_profile_ages', 'public_profile_culture', 'public_profile_dating', 'beta_synthetic_dating_profiles',
        'beta_synthetic_public_activities', 'beta_synthetic_profile_engagement', 'beta_synthetic_saved_items',
        'beta_synthetic_user_activity_ids', 'beta_synthetic_user_profile_ids', 'media_feature_enabled'];
      if (method !== 'GET' && !reads.some(id => url.pathname.endsWith('/rpc/' + id))) { unexpected.push({ method, path: url.pathname }); return route.abort(); }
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
    await context.addInitScript(({ language, theme, draftKey, legacyKey, project, token, user, original }) => {
      if (!localStorage.getItem('cleanup-fixture-seeded')) {
        localStorage.setItem('app_language', language); localStorage.setItem('app_theme', theme);
        localStorage.setItem(`sb-${project}-auth-token`, JSON.stringify({ access_token: token, refresh_token: 'not-real', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }));
        localStorage.setItem(draftKey, original); localStorage.setItem(legacyKey, 'PRIVATE LEGACY DRAFT');
        localStorage.setItem('cleanup-fixture-seeded', 'true');
      }
      window.__draftCleanup = { reads: [], failRemove: localStorage.getItem('cleanup-fail-removal') === 'true' };
      const get = Storage.prototype.getItem, remove = Storage.prototype.removeItem;
      Storage.prototype.getItem = function(k) { window.__draftCleanup.reads.push(k); return get.call(this, k); };
      Storage.prototype.removeItem = function(k) { if (k === draftKey && window.__draftCleanup.failRemove) throw Error('fixture removal failure'); return remove.call(this, k); };
    }, { language, theme, draftKey, legacyKey, project, token, user, original });
    page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    const get = key => page.evaluate(k => localStorage.getItem(k), key);
    const stored = () => get(draftKey);
    const capture = async (stage, id = 'profile-draft-cleanup') => {
      await page.getByTestId(id).scrollIntoViewIfNeeded(); await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: path.join(output, `${name}-${stage}.png`) });
    };
    const open = page.getByTestId('profile-draft-open'), confirm = page.getByTestId('profile-draft-confirm'), notice = page.getByTestId('profile-draft-notice');
    await page.goto(origin + '/settings-detail?section=delete-account', { waitUntil: 'domcontentloaded' });
    await expect(open).toBeVisible({ timeout: 30000 }); await capture('before');
    await open.click(); await expect(confirm).toBeVisible(); assert.equal(await stored(), original);
    assert.doesNotMatch(await page.getByTestId('profile-draft-cleanup').innerText(), /PRIVATE/);
    if (language === 'ckb') assert.doesNotMatch(await page.getByTestId('profile-draft-cleanup').innerText(), /[A-Za-z]/);
    for (const id of ['profile-draft-cancel', 'profile-draft-confirm']) {
      const box = await page.getByTestId(id).boundingBox(); assert.ok(box.width >= 48 && box.height >= 48 && box.x >= 0 && box.x + box.width <= width + 1);
    }
    await capture('confirmation'); await page.getByTestId('profile-draft-cancel').click(); assert.equal(await stored(), original);
    await open.click();
    const updated = JSON.stringify({ ...JSON.parse(original), revision: 2 });
    const other = await context.newPage(); await other.goto(origin + '/settings-detail?section=delete-account'); await expect(other.getByTestId('profile-draft-open')).toBeVisible();
    await other.evaluate(({ draftKey, updated }) => localStorage.setItem(draftKey, updated), { draftKey, updated }); await other.close();
    await confirm.click(); await expect(notice).toHaveAttribute('role', 'alert'); assert.equal(await stored(), updated); await capture('conflict');
    await open.click(); await confirm.click(); await expect(notice).toBeVisible(); await expect(notice).not.toHaveAttribute('role', 'alert');
    assert.equal(JSON.parse(await stored()).draft, null); await capture('cleared');
    await open.click(); await expect(page.getByTestId('profile-draft-review')).toHaveCount(0);
    assert.equal(await page.evaluate(k => window.__draftCleanup.reads.includes(k), legacyKey), false); assert.equal(await get(legacyKey), 'PRIVATE LEGACY DRAFT');
    await page.goto(origin + '/settings-detail?section=safety'); await expect(open).toBeVisible();
    await open.click(); await capture('privacy-empty');

    await page.evaluate(key => localStorage.setItem(key, '{PRIVATE DAMAGED DRAFT'), draftKey);
    await open.click(); await expect(confirm).toBeVisible();
    await expect(page.getByTestId('profile-draft-saved-at')).toHaveCount(0);
    const damagedCopy = await page.getByTestId('profile-draft-confirmation-copy').innerText();
    if (language === 'en') assert.match(damagedCopy, /cannot be read/); else assert.doesNotMatch(damagedCopy, /[A-Za-z]/);
    assert.doesNotMatch(await page.getByTestId('profile-draft-cleanup').innerText(), /PRIVATE/);
    await capture('damaged-review', 'profile-draft-review'); await page.getByTestId('profile-draft-cancel').click();
    assert.equal(await stored(), '{PRIVATE DAMAGED DRAFT');
    await open.click(); await confirm.click(); await expect(notice).not.toHaveAttribute('role', 'alert');
    const repaired = JSON.parse(await stored()); assert.equal(repaired.draft, null); assert.match(repaired.resetId, /^[0-9a-f-]{36}$/i);
    await capture('damaged-cleared');

    // Simulate an already accepted deletion in this isolated store, never call the real deletion endpoint.
    await page.evaluate(({ draftKey, legacyKey, markerKey, original, project }) => {
      localStorage.setItem(draftKey, original); localStorage.removeItem(legacyKey);
      localStorage.setItem(markerKey, JSON.stringify({ version: 1, accountDeleted: true }));
      localStorage.setItem('cleanup-fail-removal', 'true');
      localStorage.removeItem(`sb-${project}-auth-token`);
    }, { draftKey, legacyKey, markerKey, original, project });
    await page.goto(origin + '/welcome');
    const cleanupNotice = page.getByTestId('local-cleanup-notice');
    await expect(cleanupNotice).toBeVisible(); assert.equal(await stored(), original);
    assert.doesNotMatch(await cleanupNotice.innerText(), /PRIVATE|fixture|00000000/);
    await capture('deletion-pending', 'local-cleanup-notice');
    await page.evaluate(() => { window.__draftCleanup.failRemove = false; localStorage.removeItem('cleanup-fail-removal'); });
    await page.getByTestId('local-cleanup-retry').click(); await expect(cleanupNotice).toHaveCount(0);
    await expect.poll(stored).toBe(null);
    assert.equal(await get(markerKey), JSON.stringify({ version: 1, accountDeleted: true }));
    assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
    return { name, status: 'PASS', confirmedClear: true, damagedDiscard: true, conflictProtected: true, startupDeletion: true, realWrites: 0 };
  } catch (error) {
    if (page) { await page.screenshot({ path: path.join(output, name + '-failure.png') }); fs.writeFileSync(path.join(output, name + '-failure.txt'), await page.locator('body').innerText()); }
    return { name, status: 'FAIL', detail: error.message, url: page?.url(), errors, unexpected };
  } finally { await browser.close(); }
}
async function main() {
  fs.mkdirSync(output, { recursive: true }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`, results = [];
  try {
    for (const config of [['webkit', 390, 844, 'en', 'kurdlove'], ['webkit', 390, 844, 'ckb', 'midnight'],
      ['chromium', 320, 568, 'ckb', 'kurdlove'], ['chromium', 393, 851, 'en', 'midnight'], ['webkit', 844, 390, 'ckb', 'kurdlove']]) {
      const result = await check(origin, ...config); results.push(result); console.log(JSON.stringify(result));
      if (process.env.ONBOARDING_FIRST_ONLY === 'true') break;
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
