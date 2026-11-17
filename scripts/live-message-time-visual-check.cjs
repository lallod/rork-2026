const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { formatting } = require('./local-message-time-check.cjs');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.env.LIVE_MESSAGE_TIME_DIST || 'tmp/live-message-time-verified-export-2026-09-27');
const output = path.resolve(root, process.env.LIVE_MESSAGE_TIME_OUTPUT || 'tmp/live-message-time-verified-mobile-2026-09-27');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = uid(9001), peer = uid(9002), conversation = uid(9003), project = 'jajzwkfwuoxkvisvznet';
const rows = [21, 22].map((hour, i) => ({ id: uid(i + 1), conversation_id: conversation, sender_id: owner,
  body: `Local clock fixture ${i + 1}`, created_at: `2026-09-26T${hour}:30:00.123456+00:00`, read_at: i ? '2026-09-26T23:00:00Z' : null, message_type: 'text',
  media_asset_id: null, media_uri: null, shared_entity_type: null, shared_entity_id: null, shared_entity_title: null,
  shared_entity_image: null, shared_entity_meta: null, client_message_id: null }));
const profile = id => ({ user_id: id, display_name: id === owner ? 'Local tester' : 'Local conversation', gender: 'female',
  birthday: '1995-01-01', role: 'member', status: 'active', is_synthetic_user: false, bio: 'A complete local test profile.',
  about: 'This account exists only inside the browser fixture.', deleted_at: null, profile_completed_at: rows[0].created_at,
  completion_score: 100, profile_visibility: 'everyone' });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((request, response) => {
  const target = path.resolve(dist, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  if (!target.startsWith(dist + path.sep) && target !== dist) { response.writeHead(403).end(); return; }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream'); fs.createReadStream(file).pipe(response);
});
const normalized = value => value.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
function contrast(foreground, background) {
  const rgba = value => { const parts = value.match(/[\d.]+/g)?.map(Number); assert.ok(parts?.length >= 3, value); return [...parts.slice(0, 3), parts[3] ?? 1]; };
  const f = rgba(foreground), b = rgba(background);
  const luminance = rgb => rgb.slice(0, 3).map(value => { const s = value / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; })
    .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
  const a = luminance(f.slice(0, 3).map((value, i) => value * f[3] + b[i] * (1 - f[3]))), c = luminance(b);
  return (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05);
}

async function check(origin, i18n, engine, width, height, theme) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch();
  const name = `${engine}-${width}x${height}-${theme}`, errors = [], unexpected = [], writes = [], before = JSON.stringify(rows);
  let page, language = 'en', historyReads = 0, minimumTimeContrast = Infinity, minimumReceiptContrast = Infinity;
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true,
      timezoneId: engine === 'webkit' ? 'Europe/Oslo' : undefined, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.routeWebSocket('**/*', socket => socket.close());
    // Fabricated credentials and every backend request stay inside this browser fixture.
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      if (url.origin === origin && method === 'GET') return route.continue();
      if (url.hostname === 'fixture.example.invalid' && method === 'GET') return route.fulfill({ status: 200, contentType: 'image/png',
        body: fs.readFileSync(path.join(root, 'rork-2026-main/expo/assets/images/welcome-community-card.png')) });
      if (url.hostname !== `${project}.supabase.co`) return route.abort();
      let payload = [];
      const readRpc = ['/rpc/my_legal_consent_status', '/rpc/get_my_private_profile', '/rpc/public_profile_ages', '/rpc/profile_active_interests', '/rpc/public_profile_locations', '/rpc/beta_synthetic_conversations', '/rpc/public_profile_culture', '/rpc/public_profile_dating', '/rpc/beta_synthetic_public_activities', '/rpc/media_feature_enabled', '/rpc/beta_synthetic_dating_profiles', '/rpc/beta_synthetic_profile_engagement', '/rpc/beta_synthetic_saved_items', '/rpc/beta_synthetic_user_activity_ids', '/rpc/beta_synthetic_user_profile_ids'];
      if (method !== 'GET' && !readRpc.some(suffix => url.pathname.endsWith(suffix)) && url.pathname !== '/rest/v1/user_settings') {
        unexpected.push({ method, path: url.pathname }); return route.abort();
      }
      if (url.pathname === '/auth/v1/user') payload = { id: owner, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.invalid' };
      else if (url.pathname.endsWith('/rpc/my_legal_consent_status')) payload = { requires_consent: false };
      else if (url.pathname.endsWith('/rpc/get_my_private_profile')) payload = profile(owner);
      else if (url.pathname.endsWith('/rpc/media_feature_enabled')) payload = false;
      else if (url.pathname === '/rest/v1/profiles') payload = [profile(url.searchParams.get('user_id')?.startsWith('eq.') ? url.searchParams.get('user_id').slice(3) : peer)];
      else if (url.pathname.endsWith('/rpc/public_profile_ages')) payload = [{ user_id: peer, age: 31 }];
      else if (url.pathname.endsWith('/rpc/profile_active_interests')) payload = [{ user_id: peer, interests: ['Music', 'Travel', 'Cooking'] }];
      else if (url.pathname.endsWith('/rpc/public_profile_locations') || url.pathname.endsWith('/user_locations')) payload = [{ user_id: peer, city: 'Oslo', country: 'Norway', latitude: 59.91, longitude: 10.75 }];
      else if (url.pathname === '/rest/v1/profile_photos') payload = [{ id: uid(9100), user_id: peer, external_url: 'https://fixture.example.invalid/photo.png', sort_order: 0, is_primary: true, status: 'approved' }];
      else if (url.pathname === '/rest/v1/conversation_members') payload = url.searchParams.get('user_id')?.startsWith('eq.')
        ? [{ user_id: owner, conversation_id: conversation }] : (url.searchParams.get('user_id')?.startsWith('neq.') ? [peer] : [owner, peer]).map(user_id => ({ user_id, conversation_id: conversation }));
      else if (url.pathname === '/rest/v1/messages') {
        assert.equal(method, 'GET');
        if (url.searchParams.get('sender_id')?.startsWith('neq.')) payload = [];
        else { payload = [...rows].reverse(); historyReads++; }
      }
      else if (url.pathname === '/rest/v1/user_settings') {
        if (method !== 'GET') {
          assert.equal(method, 'POST'); const data = request.postDataJSON();
          assert.deepEqual(Object.keys(data).sort(), ['app_language', 'user_id']); assert.equal(data.user_id, owner);
          assert.ok(['en', 'ckb'].includes(data.app_language)); language = data.app_language; writes.push({ language });
        }
        payload = [{ user_id: owner, app_language: language, updated_at: rows[0].created_at }];
      }
      else if (!url.pathname.startsWith('/rest/v1/')) return route.abort();
      if ((request.headers().accept || '').includes('vnd.pgrst.object') && Array.isArray(payload)) payload = payload[0] || null;
      return route.fulfill({ status: 200, json: payload });
    });
    const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: owner, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.local-fixture-not-a-signature`;
    await context.addInitScript(({ project, token, owner, theme, engine }) => {
      window.__timeFixtureLifetime = Math.random();
      if (!localStorage.getItem('clock-fixture')) {
        localStorage.setItem(`sb-${project}-auth-token`, JSON.stringify({ access_token: token, refresh_token: 'local-not-real', token_type: 'bearer',
          expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: owner, role: 'authenticated', aud: 'authenticated', email: 'fixture@example.invalid' } }));
        localStorage.setItem('app_language', 'en'); localStorage.setItem('app_theme', theme); localStorage.setItem('clock-fixture', 'true');
      }
      // WebKit has no CDP timezone switch: simulate only the device's reported zone.
      if (engine === 'webkit') {
        window.__timeFixtureZone = 'Europe/Oslo'; const Native = Intl.DateTimeFormat;
        function DateTimeFormat(locales, options) { return new Native(locales, { timeZone: window.__timeFixtureZone, ...options }); }
        Object.setPrototypeOf(DateTimeFormat, Native); DateTimeFormat.prototype = Native.prototype; Intl.DateTimeFormat = DateTimeFormat;
      }
    }, { project, token, owner, theme, engine });
    page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    const cdp = engine === 'chromium' ? await context.newCDPSession(page) : null;
    if (cdp) await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Oslo' });
    const goto = route => page.goto(origin + route, { waitUntil: 'domcontentloaded' });
    const assertChat = async (lang, zone) => {
      for (const row of rows) {
        const time = page.getByTestId('chat-message-time-' + row.id).filter({ visible: true }); await expect(time).toBeVisible({ timeout: 40000 });
        await expect.poll(async () => normalized(await time.innerText())).toBe(normalized(i18n.formatAppTime(new Date(row.created_at), { hour: 'numeric', minute: '2-digit', timeZone: zone }, lang)));
        const box = await time.boundingBox(); assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1);
        const paint = await time.evaluate(node => {
          let parent = node.parentElement;
          while (parent && getComputedStyle(parent).backgroundColor === 'rgba(0, 0, 0, 0)') parent = parent.parentElement;
          const receipt = node.parentElement.querySelector('svg');
          return { text: getComputedStyle(node).color, background: getComputedStyle(parent).backgroundColor, receipt: receipt ? getComputedStyle(receipt).stroke : null };
        });
        minimumTimeContrast = Math.min(minimumTimeContrast, contrast(paint.text, paint.background));
        assert.ok(minimumTimeContrast >= 4.5, `Timestamp contrast must reach 4.5:1: ${JSON.stringify(paint)}`);
        assert.ok(paint.receipt, 'Own messages must display a delivery or read receipt');
        minimumReceiptContrast = Math.min(minimumReceiptContrast, contrast(paint.receipt, paint.background));
        assert.ok(minimumReceiptContrast >= 3, `Receipt contrast must reach 3:1: ${JSON.stringify(paint)}`);
      }
      const dates = page.locator('[data-testid^="chat-message-day-"]:visible'); await expect(dates).toHaveCount(zone === 'Europe/Oslo' ? 2 : 1);
      for (const row of zone === 'Europe/Oslo' ? rows : [rows[0]]) {
        await expect.poll(async () => normalized(await page.getByTestId('chat-message-day-' + row.id).filter({ visible: true }).innerText())).toBe(normalized(i18n.formatAppDate(row.created_at, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: zone }, lang)));
      }
      const history = await page.getByTestId('chat-history-viewport').filter({ visible: true }).boundingBox(), composer = await page.getByTestId('chat-composer').filter({ visible: true }).boundingBox();
      assert.ok(history && composer && history.height >= 48 && history.y + history.height <= composer.y + 1 && composer.y + composer.height <= height + 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      assert.equal(JSON.stringify(rows), before);
      await expect(page.getByTestId('chat-history-read-error').filter({ visible: true })).toHaveCount(0);
    };
    await goto('/messages/chat?userId=' + peer); await assertChat('en', 'Europe/Oslo');
    const lifetime = await page.evaluate(() => window.__timeFixtureLifetime); assert.ok(historyReads > 0);
    await page.screenshot({ path: path.join(output, name + '-english-oslo.png') });
    for (const zone of ['Asia/Baghdad', 'America/New_York', 'Europe/Oslo']) {
      const writesBefore = writes.length;
      if (cdp) await cdp.send('Emulation.setTimezoneOverride', { timezoneId: zone });
      else await page.evaluate(value => { window.__timeFixtureZone = value; }, zone);
      await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await assertChat('en', zone);
      assert.equal(writes.length, writesBefore); assert.equal(await page.evaluate(() => window.__timeFixtureLifetime), lifetime);
      await page.screenshot({ path: path.join(output, name + '-english-' + zone.replaceAll('/', '-') + '.png') });
    }
    await page.getByTestId('chat-back').click();
    await page.getByTestId('bottom-nav-profile').click(); await page.getByTestId('profile-settings-button').click();
    await page.getByTestId('settings-row-language').click();
    await page.getByTestId('settings-detail-app-language-ckb').click();
    await expect(page.getByTestId('settings-detail-app-language-ckb')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('settings-detail-app-language-ckb')).toBeEnabled();
    await page.locator('[data-testid="bottom-nav-chat"]:visible').click();
    await page.getByText('Local clock fixture 2', { exact: true }).filter({ visible: true }).click();
    await assertChat('ckb', 'Europe/Oslo'); assert.equal(await page.evaluate(() => window.__timeFixtureLifetime), lifetime);
    await page.screenshot({ path: path.join(output, name + '-sorani-oslo.png') });
    for (let repeat = 0; repeat < 2; repeat++) {
      await page.getByTestId('chat-back').filter({ visible: true }).click();
      await page.getByText('Local clock fixture 2', { exact: true }).filter({ visible: true }).click();
      await assertChat('ckb', 'Europe/Oslo');
    }
    if (cdp) await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Baghdad' });
    else await page.evaluate(() => { window.__timeFixtureZone = 'Asia/Baghdad'; });
    await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await assertChat('ckb', 'Asia/Baghdad');
    await page.screenshot({ path: path.join(output, name + '-sorani-baghdad.png') });
    assert.equal(await page.evaluate(() => window.__timeFixtureLifetime), lifetime);
    assert.deepEqual(writes, [{ language: 'ckb' }]); assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
    return { name, status: 'PASS', timeZoneChange: cdp ? 'Chromium emulation, no reload' : 'Simulated device-reported zone, no reload',
      languageChange: 'Real settings controls, same app document', mockPreferenceWrites: writes.length, realNetworkWrites: 0,
      minimumTimeContrast, minimumReceiptContrast, errors };
  } catch (error) {
    if (page) { await page.screenshot({ path: path.join(output, name + '-failure.png') }); fs.writeFileSync(path.join(output, name + '-failure.txt'), await page.locator('body').innerText()); }
    return { name, status: 'FAIL', detail: error.stack, errors, unexpected };
  } finally { await browser.close(); }
}
async function main() {
  fs.mkdirSync(output, { recursive: true }); const i18n = await formatting(true); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`, results = [];
  try { for (const args of [['webkit', 390, 844, 'kurdlove'], ['chromium', 360, 800, 'kurdlove'], ['chromium', 320, 568, 'midnight'], ['webkit', 430, 932, 'midnight']]) {
    if (process.env.LIVE_MESSAGE_TIME_WIDTH && args[1] !== Number(process.env.LIVE_MESSAGE_TIME_WIDTH)) continue;
    const result = await check(origin, i18n, ...args); results.push(result); console.log(JSON.stringify(result));
  } } finally { await new Promise(resolve => server.close(resolve)); }
  const status = results.length > 0 && results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL';
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ status, results }, null, 2) + '\n'); process.exitCode = status === 'PASS' ? 0 : 1;
}
main().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
