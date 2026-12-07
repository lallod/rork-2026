const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const root = path.resolve(__dirname, '..');
// Requires an isolated diagnostic export with the existing E2E/local-demo flags.
const dist = path.resolve(root, process.env.MESSAGE_HISTORY_DIST || 'tmp/local-message-project-demo-export-2026-09-27');
const output = path.resolve(root, process.env.MESSAGE_HISTORY_OUTPUT || 'tmp/local-message-project-mobile-2026-09-27');
const project = process.env.RORK_INTERACTION_SMOKE_MESSAGE_PROJECT || 'https://jajzwkfwuoxkvisvznet.supabase.co';
const polish = process.env.CHAT_MOBILE_POLISH === '1';
const coordination = process.env.LOCAL_MESSAGE_COORDINATION === '1';
const localMessageKeys = { project,
  threads: 'kurdlove:local-message-threads:v2:' + JSON.stringify([project]),
  requests: 'kurdlove:local-message-requests:v2:' + JSON.stringify([project]),
};
const source = fs.readFileSync(path.join(root, 'rork-2026-main/expo/scripts/web-interaction-smoke.cjs'), 'utf8');
const seedSource = source.slice(source.indexOf('async function seedSmokeSession('), source.indexOf('function sendJson('));
assert.ok(seedSource.includes('window.localMessageKeys = localMessageKeys'));
if (project.startsWith('api:')) {
  const folder = path.join(dist, '_expo/static/js/web');
  const entry = fs.readdirSync(folder).find(name => name.startsWith('entry-') && name.endsWith('.js'));
  assert.ok(fs.readFileSync(path.join(folder, entry), 'utf8').includes(project.slice(4)), 'Clear Expo cache before changing backend configurations');
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((request, response) => {
  const target = path.resolve(dist, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  if (!target.startsWith(dist + path.sep) && target !== dist) { response.writeHead(403).end(); return; }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(response);
});
async function check(origin, engine, language, width, height, theme) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch();
  const name = `${engine}-${language}-${width}-${theme}`, errors = [], remote = [];
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin && route.request().method() === 'GET') return route.continue();
      remote.push(route.request().method()); return route.abort();
    });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    const other = coordination ? await context.newPage() : null;
    if (other) { await other.goto(origin + '/welcome'); await page.bringToFront(); }
    const seed = vm.runInNewContext(seedSource + '\nseedSmokeSession', {
      interactionSmokeAccessMode: 'local', runLiveManagementErrorChecks: false, interactionSmokeLanguage: language, localMessageKeys,
    });
    await seed(page);
    await page.addInitScript(({ project, theme }) => {
      const owner = 'u1', peer = 'u2', foreignProject = 'https://foreign.fixture.invalid';
      const threadKey = project => 'kurdlove:local-message-threads:v2:' + JSON.stringify([project]);
      const requestKey = project => 'kurdlove:local-message-requests:v2:' + JSON.stringify([project]);
      const attemptKey = project => 'kurdlove:local-send-attempts:v2:' + JSON.stringify([project, owner, peer]);
      const message = { id: 'scoped-unbound-message', senderId: 'me', text: 'My saved local message.', type: 'text', timestamp: '12:00', read: true };
      const foreign = [[threadKey(foreignProject), 'FOREIGN PRIVATE HISTORY'], [requestKey(foreignProject), 'FOREIGN PRIVATE REQUESTS'], [attemptKey(foreignProject), 'FOREIGN PRIVATE ATTEMPTS']];
      const legacy = [['kurdlove_local_chat_threads', 'UNPROVEN PRIVATE HISTORY'], ['kurdlove_local_message_requests', 'UNPROVEN PRIVATE REQUESTS'],
        ['kurdlove:local-send-attempts:v1:' + JSON.stringify([owner, peer]), 'UNPROVEN PRIVATE ATTEMPTS']];
      if (!localStorage.getItem('local-project-test-seeded')) {
        localStorage.setItem('app_theme', theme);
        localStorage.setItem(threadKey(project), JSON.stringify([{ userId: owner, recipientId: peer, updatedAt: '2026-09-27T10:00:00Z',
          messages: [{ ...message, id: 'existing', text: 'Existing local conversation.', senderId: peer, read: false }] }]));
        localStorage.setItem(attemptKey(project), JSON.stringify({ version: 1, owner, recipient: peer, messages: [message] }));
        localStorage.setItem(requestKey(project), JSON.stringify({ requests: [], seededRecipientIds: [] }));
        foreign.forEach(([key, raw]) => localStorage.setItem(key, raw));
        localStorage.setItem('local-project-test-seeded', 'true');
      }
      const get = Storage.prototype.getItem;
      window.__localProject = { foreign, legacy, reads: [], thread: threadKey(project), attempts: attemptKey(project), originalGet: get };
      Storage.prototype.getItem = function(key) { window.__localProject.reads.push(key); return get.call(this, key); };
    }, { project, theme });
    const goto = route => page.goto(origin + route, { waitUntil: 'domcontentloaded' });
    const assertNoForeignRead = async () => {
      const valid = await page.evaluate(() => {
        const f = window.__localProject;
        return [...f.foreign, ...f.legacy].every(([key, raw]) => !f.reads.includes(key)
          && (f.originalGet.call(localStorage, key) === raw || f.originalGet.call(localStorage, key) === null));
      });
      assert.equal(valid, true); assert.doesNotMatch(await page.locator('body').innerText(), /PRIVATE (HISTORY|REQUESTS|ATTEMPTS)/);
    };
    const assertLayout = async locator => {
      // A retry may briefly replace its error with loading state before rendering again.
      await expect.poll(async () => {
        const box = await locator.boundingBox();
        return Boolean(box && box.x >= 0 && box.x + box.width <= width + 1);
      }).toBe(true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    };
    await goto('/messages/chat?userId=u2');
    await expect(page.getByText('Existing local conversation.', { exact: true })).toBeVisible({ timeout: 40000 });
    const input = page.getByTestId('chat-message-input');
    await expect(input).toBeEditable(); await input.fill('My retained draft.');
    const retrySaved = page.getByTestId('chat-local-recovery-send'); await expect(retrySaved).toBeVisible();
    await assertNoForeignRead();
    if (other) {
      await other.evaluate(async key => {
        window.__held = false;
        window.__holding = navigator.locks.request('kurdlove:local-message-lock:' + key, async () => {
          window.__held = true; await new Promise(resolve => { window.__release = resolve; });
        });
      }, localMessageKeys.threads);
      await expect.poll(() => other.evaluate(() => window.__held)).toBe(true);
      await retrySaved.click();
      const notice = page.getByTestId('chat-notice'); await expect(notice).toBeVisible();
      const text = await notice.innerText();
      if (language === 'ckb') { assert.match(text, /[\u0600-\u06ff]/); assert.doesNotMatch(text, /Another tab/); }
      else assert.match(text, /Another tab/);
      await expect(input).toHaveValue('My retained draft.');
      if (height < 500) {
        assert.ok((await page.getByTestId('chat-composer-recovery').boundingBox()).height >= 48);
        await page.getByTestId('chat-notice-dismiss').scrollIntoViewIfNeeded();
      }
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(window.__localProject.thread))[0].messages.length), 1);
      await assertLayout(notice); await page.screenshot({ path: path.join(output, name + '-busy-tab.png') });
      await other.evaluate(async () => { window.__release(); await window.__holding; });
      await page.getByTestId('chat-notice-dismiss').click();
    }
    await retrySaved.click();
    await expect(page.getByTestId('chat-local-recovery')).toHaveCount(0);
    await expect(input).toHaveValue('My retained draft.');
    await expect(page.getByText('My saved local message.', { exact: true })).toBeVisible();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(window.__localProject.thread)).flatMap(thread => thread.messages).filter(message => message.id === 'scoped-unbound-message').length), 1);
    await assertLayout(input); await page.screenshot({ path: path.join(output, name + '-scoped-retry.png') });
    if (coordination) {
      await page.evaluate(() => {
        const f = window.__localProject;
        localStorage.setItem(f.attempts, JSON.stringify({ version: 1, owner: 'u1', recipient: 'u2', messages: [{
          id: 'readback-retry', senderId: 'me', text: 'Verified retry message.', type: 'text', timestamp: '12:01', read: true,
        }] }));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(retrySaved).toBeVisible({ timeout: 30000 });
      await expect(input).toHaveValue('My retained draft.');
      await page.evaluate(() => {
        const set = Storage.prototype.setItem;
        window.__dropThreadWrites = true;
        Storage.prototype.setItem = function(key, value) {
          if (window.__dropThreadWrites && key === window.__localProject.thread) return;
          return set.call(this, key, value);
        };
      });
      await retrySaved.click();
      const notice = page.getByTestId('chat-notice'); await expect(notice).toBeVisible();
      const text = await notice.innerText();
      if (language === 'ckb') { assert.match(text, /[\u0600-\u06ff]/); assert.doesNotMatch(text, /Could not verify/); }
      else assert.match(text, /Could not verify/);
      await expect(input).toHaveValue('My retained draft.');
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(window.__localProject.attempts)).messages.length), 1);
      await assertLayout(notice); await page.screenshot({ path: path.join(output, name + '-unverified-write.png') });
      await page.evaluate(() => { window.__dropThreadWrites = false; });
      await page.getByTestId('chat-notice-dismiss').click(); await retrySaved.click();
      await expect(page.getByTestId('chat-local-recovery')).toHaveCount(0);
      await expect(page.getByText('Verified retry message.', { exact: true })).toBeVisible();
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(window.__localProject.thread)).flatMap(thread => thread.messages).filter(message => message.id === 'readback-retry').length), 1);
      await expect(input).toHaveValue('My retained draft.');
      await other.close();
    }
    if (polish) {
      const inputBox = await input.boundingBox(); assert.ok(inputBox.width >= 150, `Input too narrow: ${inputBox.width}`);
      const composerBox = await page.getByTestId('chat-composer').boundingBox();
      assert.ok(composerBox.y + composerBox.height <= height + 1, 'Composer is below the viewport');
      if (width < 480 || height < 500) {
        const toggle = page.getByTestId('chat-composer-tools-toggle');
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        const before = await input.boundingBox(); await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await expect(page.getByTestId('chat-insert-gift')).toHaveCount(0);
        for (const id of ['chat-attach-image', 'chat-insert-smile', 'chat-composer-tools-toggle', 'chat-send-message']) {
          const target = page.getByTestId(id); await expect(target).toBeVisible();
          const box = await target.boundingBox(); assert.ok(box.width >= 48 && box.height >= 48, id + ' is too small');
        }
        assert.equal((await input.boundingBox()).width, before.width, 'Opening tools shrinks the input');
        await page.screenshot({ path: path.join(output, name + '-tools.png') });
        await page.getByTestId('chat-insert-smile').click(); await expect(input).toHaveValue('My retained draft. :)');
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await toggle.click(); await expect(page.getByTestId('chat-insert-gift')).toHaveCount(0);
        await expect(input).toHaveValue('My retained draft. :)');
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await input.fill('My retained draft.');
      } else await expect(page.getByTestId('chat-attach-image')).toBeVisible();
    }
    await assertNoForeignRead();
    await page.evaluate(() => window.__localProject.legacy.forEach(([key, raw]) => localStorage.setItem(key, raw)));
    await page.reload({ waitUntil: 'domcontentloaded' });
    const historyError = page.getByTestId('chat-history-read-error'); await expect(historyError).toBeVisible({ timeout: 40000 });
    await expect(page.getByTestId('chat-local-recovery')).toHaveCount(polish ? 0 : 1); await expect(input).toHaveValue('My retained draft.');
    await page.getByTestId('chat-history-retry').click(); await expect(historyError).toBeVisible();
    if (!polish) await page.getByTestId('chat-local-recovery-reload').click();
    await expect(page.getByTestId('chat-local-recovery-send')).toHaveCount(0);
    if (polish) {
      await expect(page.getByTestId('chat-notice')).toHaveCount(0);
      await expect(historyError.getByRole('alert')).toHaveCount(1);
      assert.ok((await input.boundingBox()).width >= 150);
      await page.getByTestId('chat-send-message').click();
      await expect(input).toHaveValue('My retained draft.');
      await expect(page.getByTestId('chat-local-recovery-send')).toHaveCount(0);
    }
    await assertLayout(historyError); await assertNoForeignRead();
    const text = await historyError.innerText();
    if (language === 'ckb') { assert.match(text, /[\u0600-\u06ff]/); assert.doesNotMatch(text, /Saved messages|Nothing was deleted/); }
    else assert.match(text, /Nothing was deleted/);
    await page.screenshot({ path: path.join(output, name + '-unlinked-chat.png') });
    if (polish) {
      // Repair only isolated fixtures to verify each remaining error keeps its own recovery surface.
      await page.evaluate(() => localStorage.removeItem('kurdlove_local_chat_threads'));
      await page.getByTestId('chat-history-retry').click();
      await expect(historyError).toHaveCount(0);
      await expect(page.getByTestId('chat-local-recovery')).toBeVisible();
      await expect(page.getByTestId('chat-notice')).toHaveCount(0);
      await page.getByTestId('chat-local-recovery-reload').click();
      await expect(page.getByTestId('chat-local-recovery-send')).toHaveCount(0);
      await page.screenshot({ path: path.join(output, name + '-recovery-only-error.png') });
      await page.evaluate(() => { const f = window.__localProject; localStorage.setItem(...f.legacy[0]); localStorage.removeItem(f.legacy[2][0]); });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(historyError).toBeVisible(); await expect(page.getByTestId('chat-local-recovery')).toHaveCount(0);
      await expect(input).toHaveValue('My retained draft.');
      await page.screenshot({ path: path.join(output, name + '-history-only-error.png') });
      await page.evaluate(() => {
        const f = window.__localProject;
        localStorage.removeItem('kurdlove_local_chat_threads');
        localStorage.setItem(f.attempts, JSON.stringify({ version: 1, owner: 'u1', recipient: 'u2', messages: [{
          id: 'unavailable-event-attempt', senderId: 'me', text: 'Saved event question', type: 'text', timestamp: '12:00', read: true,
          sharedEventId: 'no-such-public-event',
        }] }));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('chat-local-recovery-send')).toBeVisible();
      await page.getByTestId('chat-local-recovery-send').click();
      const notice = page.getByTestId('chat-notice'); await expect(notice.getByRole('alert')).toBeVisible();
      assert.notEqual(await notice.getByRole('alert').evaluate(el => getComputedStyle(el).color),
        await page.getByTestId('chat-send-message').evaluate(el => getComputedStyle(el).backgroundColor), 'Error must not use the normal action color');
      await expect(input).toHaveValue('My retained draft.');
      if (height < 500) {
        const scrollArea = await page.getByTestId('chat-composer-recovery').boundingBox();
        assert.ok(scrollArea.height >= 48, 'Recovery area must be large enough to scroll');
        await page.getByTestId('chat-local-recovery-reload').scrollIntoViewIfNeeded();
        await page.getByTestId('chat-local-recovery-reload').click();
        await page.getByTestId('chat-notice-dismiss').scrollIntoViewIfNeeded();
      }
      const usableInput = await input.boundingBox();
      assert.ok(usableInput.y >= 0 && usableInput.y + usableInput.height < height - 48, 'Error/recovery content hides the input under navigation');
      assert.equal(await input.evaluate(el => {
        const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return el === hit || el.contains(hit);
      }), true, 'Input is covered by another surface');
      await assertLayout(notice); await page.screenshot({ path: path.join(output, name + '-distinct-error.png') });
      await page.getByTestId('chat-notice-dismiss').click(); await expect(notice).toHaveCount(0);
      await page.evaluate(() => localStorage.setItem(...window.__localProject.legacy[0]));
    }
    await goto('/messages'); await expect(page.getByTestId('messages-read-error')).toBeVisible({ timeout: 30000 });
    await assertNoForeignRead(); await assertLayout(page.getByTestId('messages-read-error'));
    await page.screenshot({ path: path.join(output, name + '-unlinked-inbox.png') });
    await goto('/message-requests'); await expect(page.getByTestId('message-requests-read-error')).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('message-requests-empty')).toHaveCount(0);
    await page.getByTestId('message-requests-retry').click(); await expect(page.getByTestId('message-requests-read-error')).toBeVisible();
    await assertNoForeignRead(); await assertLayout(page.getByTestId('message-requests-read-error'));
    await page.screenshot({ path: path.join(output, name + '-unlinked-requests.png') });
    assert.deepEqual(errors, []); assert.ok(!remote.some(method => method !== 'GET'));
    return { name, status: 'PASS', scopedRetryDeliveredOnce: true, draftRetained: true, unknownDataUnopenedAndPreserved: true,
      noForeignContentDisplayed: true, compactFeedbackAndComposer: polish, crossTabAndReadbackRecovery: coordination,
      checkedSurfaces: ['chat', 'inbox', 'requests'], remoteRequestsForwarded: 0 };
  } catch (error) {
    const pages = browser.contexts().flatMap(context => context.pages());
    if (pages[0]) { await pages[0].screenshot({ path: path.join(output, name + '-failure.png') }); console.error((await pages[0].locator('body').innerText()).slice(-7000)); }
    throw error;
  } finally { await browser.close(); }
}
async function main() {
  fs.mkdirSync(output, { recursive: true }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const results = [];
  try {
    const scenarios = [['webkit', 'en', 390, 844, 'kurdlove'], ['chromium', 'ckb', 360, 800, 'kurdlove'],
      ['webkit', 'ckb', 430, 932, 'midnight'], ['chromium', 'en', 320, 568, 'midnight']];
    if (polish) scenarios.push(['webkit', 'en', 568, 320, 'kurdlove'], ['chromium', 'en', 1280, 800, 'kurdlove']);
    for (const args of scenarios) {
      const result = await check(`http://127.0.0.1:${server.address().port}`, ...args); results.push(result); console.log(JSON.stringify(result));
    }
  } finally { fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2)); await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
