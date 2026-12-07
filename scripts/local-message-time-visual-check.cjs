const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { formatting } = require('./local-message-time-check.cjs');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.env.MESSAGE_TIME_DIST || 'tmp/local-message-time-demo-export-2026-09-27');
const output = path.resolve(root, process.env.MESSAGE_TIME_OUTPUT || 'tmp/local-message-time-mobile-2026-09-27');
const project = process.env.RORK_INTERACTION_SMOKE_MESSAGE_PROJECT || 'https://jajzwkfwuoxkvisvznet.supabase.co';
const localMessageKeys = { project, threads: 'kurdlove:local-message-threads:v2:' + JSON.stringify([project]), requests: 'kurdlove:local-message-requests:v2:' + JSON.stringify([project]) };
const source = fs.readFileSync(path.join(root, 'rork-2026-main/expo/scripts/web-interaction-smoke.cjs'), 'utf8');
const seedSource = source.slice(source.indexOf('async function seedSmokeSession('), source.indexOf('function sendJson('));
const iso = '2026-09-27T12:23:45.678Z';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((request, response) => {
  const target = path.resolve(dist, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  if (!target.startsWith(dist + path.sep) && target !== dist) { response.writeHead(403).end(); return; }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream'); fs.createReadStream(file).pipe(response);
});
const normalized = value => value.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
async function check(origin, i18n, engine, width, height, theme, timezoneId) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch();
  const name = `${engine}-${width}x${height}-${theme}-${timezoneId.replaceAll('/', '-')}`, errors = [], remote = [];
  let page;
  const originalTZ = process.env.TZ; process.env.TZ = timezoneId;
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, timezoneId, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', route => { if (new URL(route.request().url()).origin === origin && route.request().method() === 'GET') return route.continue(); remote.push(route.request().method()); return route.abort(); });
    page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    const seed = vm.runInNewContext(seedSource + '\nseedSmokeSession', { interactionSmokeAccessMode: 'local', runLiveManagementErrorChecks: false, interactionSmokeLanguage: '', localMessageKeys }); await seed(page);
    await page.addInitScript(({ theme, iso, key }) => {
      if (!localStorage.getItem('message-time-fixture')) {
        localStorage.setItem('app_theme', theme); localStorage.setItem('app_language', 'en');
        const row = (id, text, timestamp) => ({ id, senderId: 'u2', text, timestamp, read: true, type: 'text' });
        localStorage.setItem(key, JSON.stringify([{ userId: 'u1', recipientId: 'u2', updatedAt: iso, messages: [row('old-time', 'Older local message.', '12:34 PM'), row('utc-time', 'New local timestamp.', iso)] }]));
        localStorage.setItem('message-time-fixture', 'true');
      }
    }, { theme, iso, key: localMessageKeys.threads });
    const goto = route => page.goto(origin + route, { waitUntil: 'domcontentloaded' });
    const bytes = () => page.evaluate(key => localStorage.getItem(key), localMessageKeys.threads);
    const timeLabel = (value, language) => normalized(i18n.formatAppTime(new Date(value), { hour: 'numeric', minute: '2-digit' }, language));
    const checkTime = async (id, timestamp, language) => {
      const viewport = page.viewportSize();
      const time = page.getByTestId('chat-message-time-' + id); await expect(time).toBeVisible({ timeout: 40000 });
      assert.equal(normalized(await time.innerText()), timeLabel(timestamp, language));
      const box = await time.boundingBox(); assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width + 1);
      const history = await page.getByTestId('chat-history-viewport').boundingBox();
      assert.ok(history && history.height >= 48, 'Conversation history must retain usable space');
      assert.ok(box.y >= history.y - 1 && box.y + box.height <= history.y + history.height + 1, 'Newest message time must remain inside the visible conversation');
      const message = await page.getByTestId('chat-message-text-' + id).boundingBox();
      assert.ok(message && message.y >= history.y - 1 && message.y + message.height <= history.y + history.height + 1, 'Newest short message must remain fully readable');
      const composer = await page.getByTestId('chat-composer').boundingBox();
      assert.ok(composer && history.y + history.height <= composer.y + 1 && composer.y + composer.height <= viewport.height + 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    };
    await goto('/messages/chat?userId=u2'); await checkTime('utc-time', iso, 'en');
    await expect(page.getByTestId('chat-quick-replies')).toHaveCount(height >= 500 ? 1 : 0);
    const before = await bytes(); await expect(page.getByTestId('chat-message-time-old-time')).toHaveText('12:34 PM');
    await page.screenshot({ path: path.join(output, name + '-english.png') });
    await goto('/settings-detail?section=language'); await page.getByTestId('settings-detail-app-language-ckb').click({ timeout: 40000 });
    await expect(page.getByTestId('settings-detail-app-language-ckb')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('settings-detail-app-language-ckb')).toBeEnabled();
    await goto('/messages/chat?userId=u2'); await checkTime('utc-time', iso, 'ckb');
    await expect(page.getByTestId('chat-message-time-old-time')).toHaveText('12:34 PM'); assert.equal(await bytes(), before);
    await page.screenshot({ path: path.join(output, name + '-sorani.png') });
    if (width === 390) {
      await page.setViewportSize({ width: 568, height: 320 });
      await expect(page.getByTestId('chat-quick-replies')).toHaveCount(0);
      await checkTime('utc-time', iso, 'ckb'); assert.equal(await bytes(), before);
      await page.screenshot({ path: path.join(output, name + '-rotated.png') });
      await page.setViewportSize({ width, height });
      await expect(page.getByTestId('chat-quick-replies')).toHaveCount(1);
      await checkTime('utc-time', iso, 'ckb'); assert.equal(await bytes(), before);
    }
    const input = page.getByTestId('chat-message-input'); await input.fill('A new local message.'); await page.getByTestId('chat-send-message').click(); await expect(input).toHaveValue('');
    const after = await bytes(), messages = JSON.parse(after)[0].messages, sent = messages.at(-1);
    assert.equal(messages.length, 3); assert.equal(sent.text, 'A new local message.'); assert.equal(new Date(sent.timestamp).toISOString(), sent.timestamp);
    await checkTime(sent.id, sent.timestamp, 'ckb'); await page.screenshot({ path: path.join(output, name + '-sent.png') });
    await goto('/messages'); const conversation = page.getByTestId('conversation-local-u2'); await expect(conversation).toBeVisible({ timeout: 40000 });
    assert.ok(normalized(await conversation.innerText()).includes(timeLabel(sent.timestamp, 'ckb'))); assert.equal(await bytes(), after);
    await page.screenshot({ path: path.join(output, name + '-inbox.png') });
    await goto('/settings-detail?section=language'); await page.getByTestId('settings-detail-app-language-en').click({ timeout: 40000 });
    await expect(page.getByTestId('settings-detail-app-language-en')).toHaveAttribute('aria-checked', 'true'); await expect(page.getByTestId('settings-detail-app-language-en')).toBeEnabled();
    await goto('/messages/chat?userId=u2'); await checkTime(sent.id, sent.timestamp, 'en'); assert.equal(await bytes(), after);
    await page.reload({ waitUntil: 'domcontentloaded' }); await checkTime(sent.id, sent.timestamp, 'en'); assert.equal(await bytes(), after);
    await page.screenshot({ path: path.join(output, name + '-reopened.png') });
    assert.deepEqual(errors, []); assert.equal(remote.some(method => method !== 'GET'), false);
    return { name, status: 'PASS', errors, networkWrites: 0 };
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(output, name + '-failure.png') });
    return { name, status: 'FAIL', detail: error.stack, errors };
  }
  finally { originalTZ === undefined ? delete process.env.TZ : process.env.TZ = originalTZ; await browser.close(); }
}
async function main() {
  fs.mkdirSync(output, { recursive: true }); const i18n = await formatting(true); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`, results = [];
  try { for (const args of [['webkit', 390, 844, 'light', 'Europe/Oslo'], ['chromium', 360, 800, 'light', 'Asia/Baghdad'], ['chromium', 320, 568, 'midnight', 'America/New_York'], ['webkit', 430, 932, 'midnight', 'Europe/Oslo'], ['webkit', 568, 320, 'light', 'Asia/Baghdad']]) {
    if (process.env.MESSAGE_TIME_WIDTH && args[1] !== Number(process.env.MESSAGE_TIME_WIDTH)) continue;
    const result = await check(origin, i18n, ...args); results.push(result); console.log(JSON.stringify(result));
  } }
  finally { await new Promise(resolve => server.close(resolve)); }
  const status = results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL'; fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ status, results }, null, 2) + '\n'); process.exitCode = status === 'PASS' ? 0 : 1;
}
main().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
