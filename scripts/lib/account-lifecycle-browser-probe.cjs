const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { chromium, webkit, expect } = require('../../rork-2026-main/expo/node_modules/@playwright/test');

const PROJECT = 'jajzwkfwuoxkvisvznet';
const STAGE_ORIGIN = `https://${PROJECT}.supabase.co`;
const READ_RPCS = new Set(['my_legal_consent_status', 'get_my_private_profile', 'profile_active_interests',
  'public_profile_locations', 'public_profile_ages', 'public_profile_culture', 'public_profile_dating',
  'beta_synthetic_dating_profiles', 'beta_synthetic_public_activities', 'beta_synthetic_profile_engagement',
  'beta_synthetic_saved_items', 'beta_synthetic_user_activity_ids', 'beta_synthetic_user_profile_ids', 'media_feature_enabled']);

function allowedRequest({ url, method, body, authorization }, fixture, origin) {
  const target = new URL(url);
  if (target.origin === origin) return method === 'GET';
  if (target.origin !== STAGE_ORIGIN) return false;
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;
  if (method !== 'POST') return false;
  if (target.pathname === '/auth/v1/token') return target.searchParams.get('grant_type') === 'password'
    && body?.email === fixture.email && body?.password === fixture.password;
  let claims;
  try { claims = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url')); } catch { return false; }
  if (claims.sub !== fixture.id || claims.role !== 'authenticated') return false;
  if (READ_RPCS.has(target.pathname.replace('/rest/v1/rpc/', ''))) return true;
  if (['/rest/v1/rpc/export_my_data', '/functions/v1/delete-account-soft', '/auth/v1/logout'].includes(target.pathname)) return true;
  if (target.pathname === '/rest/v1/user_settings') return body?.user_id === fixture.id && (
    (['none', 'everyone'].includes(body.profile_visibility) && Object.keys(body).every(key => ['user_id', 'profile_visibility'].includes(key)))
    || (['en', 'ckb'].includes(body.app_language) && Object.keys(body).every(key => ['user_id', 'app_language'].includes(key))));
  // Signed URLs read only the disposable account's existing photos.
  if (target.pathname === '/storage/v1/object/sign/profile-photos') return Array.isArray(body?.paths)
    && body.paths.length > 0 && body.paths.every(value => fixture.paths.includes(value));
  if (target.pathname.startsWith('/storage/v1/object/sign/profile-photos/')) return fixture.paths.includes(
    decodeURIComponent(target.pathname.slice('/storage/v1/object/sign/profile-photos/'.length)));
  return false;
}

async function runBrowserProbe({ db, subject, observer, request, check, output }) {
  const engine = process.env.A05_BROWSER_ENGINE || 'chromium';
  assert.ok(['chromium', 'webkit'].includes(engine));
  const root = path.resolve(__dirname, '../..');
  const dist = path.join(root, 'tmp/a05-account-ui-export-2026-09-28');
  assert.ok(fs.existsSync(path.join(dist, 'index.html')), 'Build the isolated staging web export first');
  fs.mkdirSync(output, { recursive: true });
  const bundlePath = path.join(dist, '_expo/static/js/web');
  const bundleFiles = fs.readdirSync(bundlePath).filter(name => name.endsWith('.js'));
  const sourceHashes = bundleFiles.map(name => ({ name, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(bundlePath, name))).digest('hex') }));
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
  const server = http.createServer((req, res) => {
    const target = path.resolve(dist, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!target.startsWith(dist + path.sep) && target !== dist) return res.writeHead(403).end();
    const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
    res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const errors = [], denied = [], mutations = [], screenshots = [], httpErrors = [];
  let browser, page, phase = 'launch';
  const result = { engine, viewport: { width: 390, height: 844 }, sourceHashes, screenshots, errors, denied, mutations, httpErrors };
  try {
    browser = await (engine === 'webkit' ? webkit : chromium).launch();
    const context = await browser.newContext({ viewport: result.viewport, isMobile: true, hasTouch: true,
      reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true });
    await context.route('**/*', async route => {
      const req = route.request(); let body;
      try { body = req.postDataJSON(); } catch { body = null; }
      const details = { url: req.url(), method: req.method(), body, authorization: req.headers().authorization || '' };
      const safe = { method: details.method, path: new URL(details.url).pathname };
      if (!allowedRequest(details, subject, origin)) { denied.push(safe); return route.abort(); }
      if (details.method === 'POST') mutations.push(safe);
      return route.continue();
    });
    await context.addInitScript(() => {
      if (!localStorage.getItem('app_language')) localStorage.setItem('app_language', 'en');
      if (!localStorage.getItem('app_theme')) localStorage.setItem('app_theme', 'light');
    });
    page = await context.newPage(); page.setDefaultTimeout(30000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', res => { if (res.status() >= 400) httpErrors.push({ path: new URL(res.url()).pathname, status: res.status() }); });
    const goto = pathname => page.goto(origin + pathname, { waitUntil: 'domcontentloaded' });
    const click = id => page.getByTestId(id).click();
    const capture = async name => {
      await page.screenshot({ path: path.join(output, `${engine}-${name}.png`) });
      screenshots.push(`${engine}-${name}.png`);
      check(`${name}: no document horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    };
    const profile = async () => (await db.query('select display_name,birthday,gender,bio,about,profile_visibility,status from public.profiles where user_id=$1', [subject.id])).rows[0];
    const observerVisible = async () => (await request(`/rest/v1/profiles?select=user_id&user_id=eq.${subject.id}`, { token: observer.session.access_token })).data.length;
    phase = 'normal-login';
    await goto('/auth?mode=login');
    await page.getByTestId('auth-email').fill(subject.email);
    await page.getByTestId('auth-password').fill(subject.password);
    await click('auth-submit');
    await expect(page.getByTestId('auth-screen')).toHaveCount(0, { timeout: 60000 });
    await goto('/edit-profile');
    await expect(page.getByTestId('edit-profile-section-account')).toBeVisible({ timeout: 30000 });
    check('Ordinary UI login reaches the authenticated profile editor', true);
    const before = await profile();
    phase = 'start-over-cancel';
    await click('edit-profile-section-account');
    await click('edit-profile-start-over');
    await expect(page.getByTestId('app-alert-dialog')).toContainText('Nothing is saved');
    await capture('start-over-confirmation');
    await click('app-alert-cancel');
    await click('edit-profile-section-about');
    await expect(page.getByTestId('edit-profile-bio')).toHaveValue(before.bio);
    check('Cancelling Start Over retains the editable biography', true);
    phase = 'start-over-confirm';
    await click('edit-profile-section-account');
    await click('edit-profile-start-over');
    await click('app-alert-confirm');
    await expect(page.getByTestId('edit-profile-remove-photo-0')).toHaveCount(0);
    await click('edit-profile-section-about');
    await expect(page.getByTestId('edit-profile-bio')).toHaveValue('');
    await expect(page.getByTestId('edit-profile-about-me')).toHaveValue('');
    await capture('start-over-unsaved');
    check('Confirmed Start Over clears only the current editable draft', JSON.stringify(await profile()) === JSON.stringify(before));
    check('Start Over does not publish profile or photo mutations', !mutations.some(item => ['/rest/v1/profiles', '/rest/v1/profile_photos'].includes(item.path)));
    await page.reload();
    await click('edit-profile-section-about');
    await expect(page.getByTestId('edit-profile-bio')).toHaveValue(before.bio);
    check('Reload restores saved biography after unsaved Start Over', true);
    phase = 'pause-cancel';
    await click('edit-profile-section-account');
    await click('edit-profile-toggle-activation');
    await expect(page.getByTestId('app-alert-dialog')).toContainText('Existing conversations are not deleted');
    await click('app-alert-cancel');
    check('Cancelling pause leaves the profile visible', (await profile()).profile_visibility === 'everyone' && await observerVisible() === 1);
    phase = 'pause-confirm';
    await click('edit-profile-toggle-activation');
    await click('app-alert-confirm');
    await expect(page.getByTestId('edit-profile-account-notice')).toContainText('Profile deactivated.');
    await expect(page.getByTestId('edit-profile-toggle-activation')).toContainText('Reactivate profile');
    await capture('profile-paused');
    check('Confirmed pause hides the profile from another ordinary account', (await profile()).profile_visibility === 'none' && await observerVisible() === 0);
    phase = 'reactivate';
    await click('edit-profile-toggle-activation');
    await expect(page.getByTestId('edit-profile-account-notice')).toContainText('Profile reactivated.');
    check('Reactivation restores actual observer visibility', (await profile()).profile_visibility === 'everyone' && await observerVisible() === 1);
    phase = 'export';
    await goto('/settings-detail?section=data');
    const downloadPromise = page.waitForEvent('download');
    await click('settings-detail-action-download-my-data');
    const download = await downloadPromise;
    assert.equal(await download.failure(), null);
    const stream = await download.createReadStream(), chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    await download.delete();
    check('Downloaded JSON contains this account and own media', payload.account.user_id === subject.id && payload.profile.mediaAssets.some(row => row.id === subject.mediaId));
    check('Downloaded JSON excludes the observer and sensitive internal role', !JSON.stringify(payload).includes(observer.id) && !Object.hasOwn(payload.account, 'role'));
    await expect(page.getByTestId('settings-detail-notice')).toContainText('Your private data export is ready.');
    await capture('export-ready');
    await click('settings-detail-action-download-my-data');
    await expect(page.getByTestId('settings-detail-notice')).toContainText('15 minutes');
    check('Export cooldown is explained in the rendered app', true);
    await capture('export-cooldown-en');
    phase = 'export-cooldown-sorani';
    const chooseLanguage = async language => {
      await goto('/settings-detail?section=language');
      await click(`settings-detail-app-language-${language}`);
      await expect.poll(async () => (await db.query('select app_language from public.user_settings where user_id=$1', [subject.id])).rows[0]?.app_language).toBe(language);
      await expect(page.getByTestId(`settings-detail-app-language-${language}`)).toBeEnabled();
      await goto('/settings-detail?section=data');
    };
    await chooseLanguage('ckb');
    await click('settings-detail-action-download-my-data');
    await expect(page.getByTestId('settings-detail-notice')).toContainText('١٥ خولەک');
    check('Sorani displays the translated cooldown instead of English', !(await page.getByTestId('settings-detail-notice').innerText()).includes('15 minutes'));
    await capture('export-cooldown-ckb');
    await chooseLanguage('en');
    phase = 'delete-cancel';
    await goto('/settings-detail?section=delete-account');
    page.once('dialog', dialog => { check('Deletion confirmation describes revocation and retained records', dialog.message().includes('active sessions revoked') && dialog.message().includes('retained')); return dialog.dismiss(); });
    await click('settings-detail-action-delete-account');
    check('Cancelling deletion leaves account active without a queued request', (await profile()).status === 'active'
      && Number((await db.query('select count(*) from public.account_deletion_requests where user_id=$1', [subject.id])).rows[0].count) === 0);
    await capture('delete-cancelled');
    phase = 'delete-confirm';
    page.once('dialog', dialog => dialog.accept());
    await click('settings-detail-action-delete-account');
    await expect(page.getByTestId('welcome-create-account')).toBeVisible({ timeout: 60000 });
    await expect(page.getByTestId('local-cleanup-notice')).toHaveCount(0, { timeout: 15000 });
    const state = (await db.query(`select p.status,p.profile_visibility,r.status as queue_status,
      (select count(*)::int from auth.sessions where user_id=$1) as sessions
      from public.profiles p join public.account_deletion_requests r on r.user_id=p.user_id where p.user_id=$1`, [subject.id])).rows[0];
    check('UI deletion queues the account, hides the profile and revokes sessions', state?.status === 'deleted' && state.profile_visibility === 'none' && state.queue_status === 'requested' && state.sessions === 0);
    check('UI deletion removes the local Supabase session', await page.evaluate(project => !localStorage.getItem(`sb-${project}-auth-token`), PROJECT));
    check('Completed local cleanup leaves no pending status notice', true);
    await capture('deleted-signed-out');
    await goto('/edit-profile');
    await expect(page.getByTestId('welcome-create-account')).toBeVisible();
    check('Deleted session cannot reopen the authenticated editor', await page.getByTestId('edit-profile-save').count() === 0);
    check('No unexpected mutation or third-party network request', denied.length === 0);
    check('No uncaught browser errors', errors.length === 0);
    return result;
  } catch (error) {
    if (page && phase !== 'normal-login') await page.screenshot({ path: path.join(output, `${engine}-failure.png`) }).catch(() => {});
    const visibleState = page ? { route: new URL(page.url()).pathname, text: (await page.locator('body').innerText()).slice(0, 6000).replaceAll(subject.email, '[fixture email]') } : null;
    fs.writeFileSync(path.join(output, 'browser-failure.json'), JSON.stringify({ ...result, phase, visibleState }, null, 2) + '\n');
    throw new Error(`Browser phase ${phase}: ${error.message}`);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}
module.exports = { allowedRequest, runBrowserProbe };
