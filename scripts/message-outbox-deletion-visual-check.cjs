const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium, webkit } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.env.MESSAGE_HISTORY_DIST || 'rork-2026-main/expo/dist');
const output = path.resolve(root, process.env.MESSAGE_HISTORY_OUTPUT || 'tmp/outbox-deletion-mobile-2026-09-27');
const project = process.env.OUTBOX_TEST_PROJECT || 'https://jajzwkfwuoxkvisvznet.supabase.co';
if (project.startsWith('api:')) {
  const scripts = path.join(dist, '_expo/static/js/web');
  const entry = fs.readdirSync(scripts).find(name => name.startsWith('entry-') && name.endsWith('.js'));
  if (!entry || !fs.readFileSync(path.join(scripts, entry), 'utf8').includes(project.slice(4))) {
    throw Error('API fixture requires a fresh API-configured export. Clear the Expo bundler cache when changing providers.');
  }
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((request, response) => {
  const target = path.resolve(dist, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  if (!target.startsWith(dist + path.sep) && target !== dist) { response.writeHead(403).end(); return; }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(response);
});
async function check(origin, engine, language, width, height, theme, historical) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch();
  const name = `${engine}-${language}-${width}-${theme}-${historical ? 'historical' : 'current'}`;
  const errors = [], remote = [];
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', route => {
      const request = route.request();
      if (new URL(request.url()).origin === origin && request.method() === 'GET') return route.continue();
      remote.push({ method: request.method(), path: new URL(request.url()).pathname });
      return route.abort();
    });
    await context.addInitScript(({ project, language, theme, historical }) => {
      const owner = '00000000-0000-4000-8000-000000009901', peer = '00000000-0000-4000-8000-000000009902';
      const key = (project, owner) => 'kurdlove:message-outbox:v3:' + JSON.stringify([project, owner, peer]);
      const own = key(project, owner), old = `kurdlove:message-outbox:v2:${owner}:${peer}`;
      const marker = historical ? 'kurdlove:chat-draft-deletion:v1:' + JSON.stringify(['live', owner, project])
        : 'kurdlove:message-outbox-deletion:v1:' + JSON.stringify([project, owner]);
      const foreign = [[key('https://foreign.fixture.invalid', owner), 'FOREIGN PRIVATE QUEUE'], [key(project, 'other'), 'OTHER ACCOUNT PRIVATE QUEUE'],
        ['local-message-retention-fixture', 'LOCAL PRIVATE JOURNAL']];
      if (!localStorage.getItem('outbox-test-seeded')) {
        localStorage.setItem('app_language', language); localStorage.setItem('app_theme', theme);
        localStorage.setItem(own, 'RETIRED PRIVATE QUEUE');
        localStorage.setItem(marker, JSON.stringify({ version: 1, accountDeleted: true }));
        foreign.forEach(([key, value]) => localStorage.setItem(key, value));
        localStorage.setItem('outbox-test-seeded', 'true');
      }
      window.__outboxFixture = { own, old, marker, foreign, reads: [], removes: [], failRemoval: !localStorage.getItem('outbox-test-restarted') };
      const get = Storage.prototype.getItem, remove = Storage.prototype.removeItem;
      Storage.prototype.getItem = function(key) { window.__outboxFixture.reads.push(key); return get.call(this, key); };
      Storage.prototype.removeItem = function(key) {
        window.__outboxFixture.removes.push(key);
        if (key === own && window.__outboxFixture.failRemoval) throw Error('Simulated local removal failure');
        return remove.call(this, key);
      };
    }, { project, language, theme, historical });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/welcome', { waitUntil: 'domcontentloaded' });
    const notice = page.getByTestId('local-cleanup-notice'), retry = page.getByTestId('local-cleanup-retry');
    await notice.waitFor({ timeout: 40000 }); await page.evaluate(() => document.fonts.ready);
    const text = await notice.innerText();
    assert.doesNotMatch(text, /PRIVATE|fixture|00000000/);
    if (language === 'ckb') { assert.match(text, /[\u0600-\u06ff]/); assert.doesNotMatch(text, /[A-Za-z]/); }
    else assert.match(text, /could not be confirmed/);
    const box = await retry.boundingBox();
    assert.ok(box.width >= 48 && box.height >= 48 && box.x >= 0 && box.x + box.width <= width && box.y + box.height <= height + 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const forbiddenReads = await page.evaluate(() => window.__outboxFixture.foreign.some(([key]) => window.__outboxFixture.reads.includes(key)));
    assert.equal(forbiddenReads, false);
    await page.screenshot({ path: path.join(output, name + '-cleanup-pending.png') });
    await page.evaluate(() => { window.__outboxFixture.failRemoval = false; });
    await retry.click(); await notice.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => localStorage.getItem(window.__outboxFixture.own)), null);
    assert.equal(await page.evaluate(() => localStorage.getItem(window.__outboxFixture.marker)), JSON.stringify({ version: 1, accountDeleted: true }));
    assert.equal(await page.evaluate(() => window.__outboxFixture.foreign.every(([key, value]) => localStorage.getItem(key) === value)), true);
    await page.screenshot({ path: path.join(output, name + '-cleanup-complete.png') });
    await page.evaluate(() => {
      localStorage.setItem(window.__outboxFixture.old, 'UNPROVEN LEGACY PRIVATE QUEUE');
      localStorage.setItem('outbox-test-restarted', 'true');
    });
    await page.reload({ waitUntil: 'domcontentloaded' }); await notice.waitFor({ timeout: 40000 });
    await retry.click(); await page.waitForFunction(() => document.querySelector('[data-testid="local-cleanup-retry"]')?.getAttribute('aria-disabled') !== 'true');
    assert.equal(await notice.isVisible(), true);
    assert.equal(await page.evaluate(() => window.__outboxFixture.reads.includes(window.__outboxFixture.old)), false);
    assert.equal(await page.evaluate(() => localStorage.getItem(window.__outboxFixture.old)), 'UNPROVEN LEGACY PRIVATE QUEUE');
    assert.equal(await page.evaluate(() => window.__outboxFixture.foreign.every(([key, value]) => localStorage.getItem(key) === value)), true);
    assert.doesNotMatch(await page.locator('body').innerText(), /PRIVATE QUEUE|PRIVATE JOURNAL/);
    await page.screenshot({ path: path.join(output, name + '-legacy-kept.png') });
    assert.deepEqual(errors, []);
    assert.ok(!remote.some(request => request.method !== 'GET'), 'No remote mutation should be attempted');
    return { name, status: 'PASS', currentOwnerErasedAfterRetry: true, foreignBytesPreserved: true,
      unknownLegacyPreservedAndReported: true, markerPreserved: true, translated: true, remoteRequestsForwarded: 0 };
  } finally { await browser.close(); }
}
async function main() {
  fs.mkdirSync(output, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`, results = [];
    for (const args of [['webkit', 'en', 390, 844, 'kurdlove', false], ['chromium', 'ckb', 360, 800, 'kurdlove', true],
      ['webkit', 'ckb', 430, 932, 'midnight', false], ['chromium', 'en', 320, 568, 'midnight', true]]) results.push(await check(origin, ...args));
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2)); console.log(JSON.stringify(results, null, 2));
  } finally { await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
