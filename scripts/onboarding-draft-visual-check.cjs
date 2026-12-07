const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.env.ONBOARDING_DIST || 'tmp/onboarding-draft-export-2026-09-27');
const output = path.resolve(root, process.env.ONBOARDING_OUTPUT || 'tmp/onboarding-draft-mobile-2026-09-27');
const project = 'jajzwkfwuoxkvisvznet', owner = '00000000-0000-4000-8000-000000009001';
const draftKey = `kurdlove.onboardingDraft.v2:${encodeURIComponent(JSON.stringify([`https://${project}.supabase.co`, 'live', owner]))}`;
const legacyKey = `kurdlove.onboardingDraft.${owner}`;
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
    bio: '', about: '', deleted_at: null, completion_score: 30, profile_completed_at: null };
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
      if (method !== 'GET' && !reads.some(id => url.pathname.endsWith('/rpc/' + id))) {
        unexpected.push({ method, path: url.pathname }); return route.abort();
      }
      let data = [];
      if (url.pathname === '/auth/v1/user') data = user;
      else if (url.pathname.endsWith('/rpc/my_legal_consent_status')) data = { requires_consent: false };
      else if (url.pathname.endsWith('/rpc/get_my_private_profile')) data = profile;
      else if (url.pathname.endsWith('/rpc/profile_active_interests')) data = [{ user_id: owner, interests: ['Travel', 'Coffee', 'Cooking'] }];
      else if (url.pathname === '/rest/v1/profiles') data = [profile];
      else if (url.pathname === '/rest/v1/user_settings') data = [{ user_id: owner, app_language: language }];
      else if (url.pathname === '/rest/v1/user_locations') data = [{ user_id: owner, city: 'Oslo', country: 'Norway', latitude: 59.91, longitude: 10.75 }];
      else if (url.pathname.endsWith('/rpc/media_feature_enabled')) data = false;
      if ((req.headers().accept || '').includes('vnd.pgrst.object') && Array.isArray(data)) data = data[0] || null;
      return route.fulfill({ status: 200, json: data });
    });
    await context.addInitScript(({ language, theme, draftKey, legacyKey, project, token, user }) => {
      if (localStorage.getItem('onboarding-fixture-seeded')) return;
      localStorage.setItem('app_language', language); localStorage.setItem('app_theme', theme);
      localStorage.setItem(`sb-${project}-auth-token`, JSON.stringify({ access_token: token, refresh_token: 'not-real', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }));
      localStorage.setItem(draftKey, '{broken');
      localStorage.setItem(legacyKey, JSON.stringify({ activeStep: 0, fields: { name: 'Legacy name', gender: 'male', photos: 'blob:expired' } }));
      localStorage.setItem('onboarding-fixture-seeded', 'true');
    }, { language, theme, draftKey, legacyKey, project, token, user });
    page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    const stored = () => page.evaluate(key => localStorage.getItem(key), draftKey);
    const capture = async (stage, target) => {
      if (target) await page.getByTestId(target).scrollIntoViewIfNeeded();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: path.join(output, `${name}-${stage}.png`) });
    };
    await page.goto(origin + '/onboarding-profile', { waitUntil: 'domcontentloaded' });
    const warning = page.getByTestId('onboarding-draft-warning');
    await expect(warning).toBeVisible({ timeout: 30000 }); await expect(warning).toHaveAttribute('role', 'alert');
    await capture('corrupt-draft', 'onboarding-draft-warning');
    if (language === 'ckb') assert.doesNotMatch(await warning.innerText(), /Your saved draft/);
    await page.getByTestId('onboarding-step-finish').click();
    await page.getByTestId('onboarding-field-short-bio').fill('Still editing without local autosave.');
    await page.waitForTimeout(650); assert.equal(await stored(), '{broken');

    await page.getByTestId('profile-draft-open').click(); await expect(page.getByTestId('profile-draft-confirm')).toBeVisible();
    await page.getByTestId('profile-draft-review').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(output, `${name}-inline-damaged-review.png`) });
    await page.getByTestId('profile-draft-confirm').click();
    await expect.poll(async () => {
      const raw = await stored();
      // The original damaged bytes remain until the asynchronous clear is verified.
      if (raw === '{broken') return 'clear-pending';
      return JSON.parse(raw).draft;
    }).toBe(null);
    const resetId = JSON.parse(await stored()).resetId; assert.match(resetId, /^[0-9a-f-]{36}$/i);
    await expect(page.getByTestId('onboarding-field-short-bio')).toHaveValue('Still editing without local autosave.');
    await page.getByTestId('onboarding-field-short-bio').fill('Current entries remain unsaved after explicit cleanup.');
    await page.waitForTimeout(650); assert.equal(JSON.parse(await stored()).draft, null);
    await page.reload(); await expect(page.getByTestId('onboarding-step-finish')).toBeVisible({ timeout: 30000 });
    await page.getByTestId('onboarding-step-finish').click();
    await page.getByTestId('onboarding-field-short-bio').fill('Draft saving works in this fresh session.');
    await expect.poll(async () => JSON.parse(await stored()).draft?.fields.bio).toBe('Draft saving works in this fresh session.');
    assert.equal(JSON.parse(await stored()).resetId, resetId);

    // Replace only our deliberately corrupt fixture inside this isolated browser context.
    const draft = { activeStep: 3, updatedAt: '2026-09-27T12:00:00Z', fields: { bio: 'Restored local introduction.', aboutMe: 'A longer introduction restored from this isolated draft.' } };
    await page.evaluate(({ draftKey, project, owner, draft }) => localStorage.setItem(draftKey,
      JSON.stringify({ version: 2, project: `https://${project}.supabase.co`, mode: 'live', owner, revision: 1, draft })), { draftKey, project, owner, draft });
    await page.reload();
    await expect(page.getByTestId('onboarding-field-short-bio')).toHaveValue(draft.fields.bio, { timeout: 30000 });
    await expect(page.getByTestId('onboarding-legacy-draft')).toBeVisible();
    await expect(page.getByTestId('onboarding-remove-photo-0')).toHaveCount(0);
    if (language === 'ckb') assert.doesNotMatch(await page.getByTestId('onboarding-legacy-draft').innerText(), /An older profile/);
    await capture('restored-finish', 'onboarding-field-short-bio');
    if (language === 'ckb') assert.doesNotMatch(await page.locator('body').innerText(), /\b\d+ words?\b/);
    const unchanged = await stored(); await page.waitForTimeout(650); assert.equal(await stored(), unchanged);
    await page.getByTestId('onboarding-field-short-bio').fill('A new introduction that should survive reload.');
    await expect.poll(async () => JSON.parse(await stored()).draft.fields.bio).toBe('A new introduction that should survive reload.');
    assert.doesNotMatch(await stored(), /"photos"|"gender"|"birthDate"|"name"|blob:/);
    await page.reload(); await expect(page.getByTestId('onboarding-field-short-bio')).toHaveValue('A new introduction that should survive reload.');

    const other = await context.newPage(); other.on('pageerror', e => errors.push(e.message));
    await other.goto(origin + '/onboarding-profile');
    await expect(other.getByTestId('onboarding-field-short-bio')).toHaveValue('A new introduction that should survive reload.');
    await page.getByTestId('onboarding-field-short-bio').fill('The first window owns this latest change.');
    await expect.poll(async () => JSON.parse(await stored()).draft.fields.bio).toBe('The first window owns this latest change.');
    const beforeConflict = await stored(); await other.getByTestId('onboarding-field-short-bio').fill('A conflicting change in the second window.');
    await expect(other.getByTestId('onboarding-draft-warning')).toBeVisible(); assert.equal(await stored(), beforeConflict);
    await other.getByTestId('onboarding-draft-warning').scrollIntoViewIfNeeded();
    await other.screenshot({ path: path.join(output, `${name}-other-tab-conflict.png`) }); await other.close();
    for (const step of ['about', 'kurdish', 'dating', 'finish']) {
      await page.getByTestId('onboarding-step-' + step).click();
      await capture('step-' + step, 'onboarding-step-' + step);
    }
    assert.ok(await page.evaluate(key => localStorage.getItem(key), legacyKey));
    assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
    return { name, status: 'PASS', steps: 4, inlineDamagedDiscard: true, freshDraftAfterRepair: true, restoredDraft: true, conflictProtected: true, realWrites: 0 };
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
