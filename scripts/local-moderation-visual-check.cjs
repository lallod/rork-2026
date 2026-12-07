const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.env.LOCAL_MODERATION_DIST || 'tmp/local-moderation-demo-export-2026-09-27');
const output = path.resolve(root, process.env.LOCAL_MODERATION_OUTPUT || 'tmp/local-moderation-mobile-2026-09-27');
const project = process.env.RORK_INTERACTION_SMOKE_MESSAGE_PROJECT || 'https://jajzwkfwuoxkvisvznet.supabase.co';
const localMessageKeys = { project, threads: 'kurdlove:local-message-threads:v2:' + JSON.stringify([project]), requests: 'kurdlove:local-message-requests:v2:' + JSON.stringify([project]) };
const source = fs.readFileSync(path.join(root, 'rork-2026-main/expo/scripts/web-interaction-smoke.cjs'), 'utf8');
const seedSource = source.slice(source.indexOf('async function seedSmokeSession('), source.indexOf('function sendJson('));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((request, response) => {
  const target = path.resolve(dist, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  if (!target.startsWith(dist + path.sep) && target !== dist) { response.writeHead(403).end(); return; }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream'); fs.createReadStream(file).pipe(response);
});

async function check(origin, engine, language, width, height, theme) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch();
  const name = `${engine}-${language}-${width}x${height}-${theme}`, errors = [], remote = [], dialogs = [];
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin && route.request().method() === 'GET') return route.continue();
      remote.push(route.request().method()); return route.abort();
    });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    const seed = vm.runInNewContext(seedSource + '\nseedSmokeSession', { interactionSmokeAccessMode: 'local', runLiveManagementErrorChecks: false, interactionSmokeLanguage: language, localMessageKeys });
    await seed(page);
    await page.addInitScript(({ project, theme }) => {
      const key = 'kurdlove:local-moderation:v2:' + JSON.stringify([project, 'me']);
      const foreign = ['kurdlove:local-moderation:v2:' + JSON.stringify([project, '2']), 'kurdlove:local-moderation:v2:' + JSON.stringify(['https://other.fixture.invalid', 'me'])];
      if (!localStorage.getItem('moderation-test-seeded')) {
        localStorage.setItem('app_theme', theme); foreign.forEach(key => localStorage.setItem(key, 'FOREIGN PRIVATE REQUESTS'));
        localStorage.setItem('moderation-test-seeded', 'true');
      }
      const get = Storage.prototype.getItem;
      window.__moderationFixture = { key, foreign, reads: [], get, legacy: 'kurdlove_local_moderation_queue' };
      Storage.prototype.getItem = function(key) { window.__moderationFixture.reads.push(key); return get.call(this, key); };
    }, { project, theme });
    let accept = false;
    page.on('dialog', dialog => { dialogs.push(dialog.message()); return accept ? dialog.accept() : dialog.dismiss(); });
    const goto = route => page.goto(origin + route, { waitUntil: 'domcontentloaded' });
    const queue = () => page.evaluate(() => JSON.parse(localStorage.getItem(window.__moderationFixture.key)));
    const layout = async locator => {
      await locator.scrollIntoViewIfNeeded(); const box = await locator.boundingBox();
      assert.ok(box && box.x >= -1 && box.x + box.width <= width + 1, 'Content exceeds viewport');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    };
    const languageCheck = async (locator, english) => {
      const text = await locator.innerText();
      if (language === 'ckb') { assert.match(text, /[\u0600-\u06ff]/); assert.doesNotMatch(text, /Demo|request|device|Could not|Nothing was/); }
      else assert.match(text, english);
    };
    await goto('/settings-detail?section=delete-account');
    const action = page.getByTestId('settings-detail-action-delete-account');
    await expect(action).toBeVisible({ timeout: 40000 }); await layout(action);
    await action.click(); assert.equal(await queue(), null, 'Cancel must not persist anything');
    accept = true; await action.click(); const notice = page.getByTestId('settings-detail-notice');
    await expect(notice).toBeVisible(); await languageCheck(notice, /has not been deleted/); await layout(notice);
    assert.equal((await queue()).items.length, 1); assert.equal((await queue()).ownerId, 'me');
    const saved = await queue(); await action.click(); await expect(action).toBeEnabled(); assert.deepEqual(await queue(), saved);
    await page.screenshot({ path: path.join(output, name + '-deletion-request.png') });
    if (language === 'ckb') { assert.ok(dialogs.every(message => /[\u0600-\u06ff]/.test(message))); assert.ok(dialogs.every(message => !message.includes('This only saves'))); }

    await goto('/report?targetType=profile&targetId=2');
    await page.getByTestId('report-reason-spam').click({ timeout: 40000 });
    await page.getByTestId('report-details').fill('A local demo report.'); await page.getByTestId('report-submit').click();
    const success = page.getByTestId('report-success'); await expect(success).toBeVisible();
    await languageCheck(success, /has not been sent to moderators/); await layout(success);
    assert.equal((await queue()).items.length, 2); await page.screenshot({ path: path.join(output, name + '-report-saved.png') });

    await goto('/settings-detail?section=delete-account');
    const cleanup = page.getByTestId('demo-request-cleanup'), reviewOpen = page.getByTestId('demo-cleanup-open'), review = page.getByTestId('demo-cleanup-review');
    const confirm = page.getByTestId('demo-cleanup-confirm'), cleanupNotice = page.getByTestId('demo-cleanup-notice');
    await expect(cleanup).toBeVisible({ timeout: 40000 }); await languageCheck(cleanup, /Saved demo requests/);
    const beforeCleanup = await queue(); await reviewOpen.click(); await expect(review).toBeVisible(); await layout(review);
    await languageCheck(review, /2 saved demo requests/); assert.deepEqual(await queue(), beforeCleanup);
    for (const button of [confirm, page.getByTestId('demo-cleanup-cancel')]) { await layout(button); assert.ok((await button.boundingBox()).height >= 44); }
    await page.screenshot({ path: path.join(output, name + '-cleanup-review.png') });
    await page.getByTestId('demo-cleanup-cancel').click(); await expect(review).toHaveCount(0); assert.deepEqual(await queue(), beforeCleanup);
    await reviewOpen.click(); await expect(review).toBeVisible();
    await page.evaluate(() => { const f = window.__moderationFixture, data = JSON.parse(localStorage.getItem(f.key)); data.items.push({ ...data.items[0], id: 'later-request', reason: 'later request' }); localStorage.setItem(f.key, JSON.stringify(data)); });
    await confirm.click(); await expect(cleanupNotice).toHaveAttribute('role', 'alert'); await languageCheck(cleanupNotice, /changed/); assert.equal((await queue()).items.length, 3);
    await page.screenshot({ path: path.join(output, name + '-cleanup-changed.png') });

    await reviewOpen.click(); await expect(review).toBeVisible();
    const other = await context.newPage(); await other.goto(origin + '/welcome', { waitUntil: 'domcontentloaded' });
    await other.evaluate(() => { navigator.locks.request('kurdlove:local-moderation:storage', async () => { window.__holdingModerationLock = true; await new Promise(resolve => { window.__releaseModerationLock = resolve; }); }); });
    await expect.poll(() => other.evaluate(() => window.__holdingModerationLock)).toBe(true);
    await page.bringToFront();
    // Backgrounding may invalidate the first review; a fresh one is blocked by the held lock too.
    if (await confirm.count()) await confirm.click(); else await reviewOpen.click();
    await expect(cleanupNotice).toHaveAttribute('role', 'alert'); await languageCheck(cleanupNotice, /another tab/); assert.equal((await queue()).items.length, 3);
    await other.evaluate(() => window.__releaseModerationLock()); await other.close();
    await page.bringToFront(); await reviewOpen.click(); await expect(review).toBeVisible(); await confirm.click();
    await expect(cleanupNotice).toBeVisible(); await languageCheck(cleanupNotice, /are unchanged/); assert.equal(await queue(), null);
    await layout(cleanupNotice); await page.screenshot({ path: path.join(output, name + '-cleanup-complete.png') });
    await reviewOpen.click(); await languageCheck(cleanupNotice, /No saved demo requests/); assert.equal(await queue(), null);

    await page.evaluate(() => localStorage.setItem(window.__moderationFixture.key, JSON.stringify({ version: 1, project: JSON.parse(window.__moderationFixture.key.slice('kurdlove:local-moderation:v2:'.length))[0], ownerId: 'me', items: [{ id: 'lost-ack', category: 'profile', title: 'Demo', reason: 'Demo', reportedBy: 'Me', reportedAt: 'Just now', severity: 'low', status: 'open', target: 'me' }] })));
    await reviewOpen.click(); await expect(review).toBeVisible();
    await page.evaluate(() => { const remove = Storage.prototype.removeItem; Storage.prototype.removeItem = function(key) { remove.call(this, key); if (key === window.__moderationFixture.key) { Storage.prototype.removeItem = remove; throw new Error('fixture lost acknowledgement'); } }; });
    await confirm.click(); await expect(cleanupNotice).toHaveAttribute('role', 'alert'); assert.equal(await queue(), null);
    await reviewOpen.click(); await languageCheck(cleanupNotice, /No saved demo requests/);

    if (process.env.LOCAL_MESSAGE_REQUEST_CLEANUP === '1') {
      const key = localMessageKeys.requests;
      await page.evaluate(key => {
        const request = (id, action, stage = 'completed', recipientId = 'u1') => ({ id, recipientId, requesterId: 'u2', name: 'Member', avatar: '', message: 'Private demo request', time: '1h',
          ...(action ? { resolution: { action, stage, ...(action === 'accept' ? { message: { id: 'accepted-' + id, senderId: 'u2', text: 'Private demo request', timestamp: '12:00', read: false, type: 'text' } } : {}) } } : {}) });
        localStorage.setItem(key, JSON.stringify({ version: 1, requests: [request('accepted', 'accept'), request('declined', 'decline'), request('pending'), request('prepared', 'accept', 'prepared'), request('foreign', 'decline', 'completed', 'u9')], seededRecipientIds: ['u1', 'u9'], metadata: 'keep' }));
      }, key);
      const savedRequests = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
      const getBytes = () => page.evaluate(key => localStorage.getItem(key), key);
      const original = await savedRequests();
      const otherStores = await page.evaluate(key => Object.fromEntries(Object.entries(localStorage).filter(([name]) => name !== key)), key);
      const box = page.getByTestId('demo-message-cleanup'), open = page.getByTestId('demo-message-cleanup-open');
      const reviewed = page.getByTestId('demo-message-cleanup-review'), remove = page.getByTestId('demo-message-cleanup-confirm'), feedback = page.getByTestId('demo-message-cleanup-notice');
      await layout(box); await languageCheck(box, /Completed demo message requests/);
      await open.click(); await expect(reviewed).toBeVisible(); await layout(reviewed); await languageCheck(reviewed, /2 completed demo message requests/);
      assert.deepEqual(await savedRequests(), original);
      for (const button of [remove, page.getByTestId('demo-message-cleanup-cancel')]) { await layout(button); assert.ok((await button.boundingBox()).height >= 48); }
      await page.screenshot({ path: path.join(output, name + '-message-cleanup-review.png') });
      await page.getByTestId('demo-message-cleanup-cancel').click(); assert.deepEqual(await savedRequests(), original);
      await open.click(); await expect(reviewed).toBeVisible();
      await page.evaluate(key => { const state = JSON.parse(localStorage.getItem(key)); state.metadata = 'new data'; localStorage.setItem(key, JSON.stringify(state)); }, key);
      const changed = await getBytes(); await remove.click(); await expect(feedback).toHaveAttribute('role', 'alert'); await languageCheck(feedback, /changed/); assert.equal(await getBytes(), changed);
      await page.screenshot({ path: path.join(output, name + '-message-cleanup-changed.png') });
      const otherTab = await context.newPage(); await otherTab.goto(origin + '/welcome', { waitUntil: 'domcontentloaded' });
      await otherTab.evaluate(key => { navigator.locks.request('kurdlove:local-message-lock:' + key, async () => { window.__messageCleanupHeld = true; await new Promise(resolve => { window.__releaseMessageCleanup = resolve; }); }); }, key);
      await expect.poll(() => otherTab.evaluate(() => window.__messageCleanupHeld)).toBe(true); await page.bringToFront();
      await open.click(); await expect(feedback).toHaveAttribute('role', 'alert'); await languageCheck(feedback, /Could not review/); assert.equal(await getBytes(), changed);
      await otherTab.evaluate(() => window.__releaseMessageCleanup()); await otherTab.close(); await page.bringToFront();
      await open.click(); await expect(reviewed).toBeVisible();
      await page.evaluate(key => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function(name, value) { if (name === key) { Storage.prototype.setItem = set; return; } return set.call(this, name, value); }; }, key);
      await remove.click(); await expect(feedback).toHaveAttribute('role', 'alert'); assert.equal(await getBytes(), changed);
      await open.click(); await expect(reviewed).toBeVisible(); await remove.click(); await expect(feedback).toBeVisible(); await languageCheck(feedback, /unchanged/);
      assert.deepEqual((await savedRequests()).requests, original.requests.slice(2)); assert.deepEqual((await savedRequests()).seededRecipientIds, original.seededRecipientIds);
      assert.equal((await savedRequests()).metadata, 'new data'); await layout(feedback); await page.screenshot({ path: path.join(output, name + '-message-cleanup-complete.png') });
      await open.click(); await languageCheck(feedback, /No completed/);
      await page.evaluate(key => localStorage.setItem(key, 'BROKEN PRIVATE MESSAGE REQUESTS'), key); await open.click(); await expect(feedback).toHaveAttribute('role', 'alert'); await languageCheck(feedback, /Nothing was deleted/); await expect(reviewed).toHaveCount(0);
      assert.equal(await getBytes(), 'BROKEN PRIVATE MESSAGE REQUESTS');
      await page.evaluate(() => localStorage.setItem('kurdlove_local_message_requests', 'UNLINKED PRIVATE MESSAGE REQUESTS'));
      await open.click(); await expect(feedback).toHaveAttribute('role', 'alert'); await expect(reviewed).toHaveCount(0); await layout(feedback);
      assert.equal(await page.evaluate(() => window.__moderationFixture.reads.includes('kurdlove_local_message_requests')), false);
      assert.doesNotMatch(await box.innerText(), /PRIVATE MESSAGE REQUESTS/);
      const retained = await page.evaluate(otherStores => Object.entries(otherStores).every(([name, raw]) => localStorage.getItem(name) === raw), otherStores);
      assert.equal(retained, true, 'Unrelated storage changed during message cleanup');
      await page.screenshot({ path: path.join(output, name + '-message-cleanup-legacy.png') });
    }

    await page.evaluate(() => localStorage.setItem(window.__moderationFixture.key, 'BROKEN PRIVATE REQUESTS'));
    await goto('/settings-detail?section=delete-account'); await action.click();
    await expect(notice).toHaveAttribute('role', 'alert'); await languageCheck(notice, /Nothing was changed/); await layout(notice);
    assert.equal(await page.evaluate(() => localStorage.getItem(window.__moderationFixture.key)), 'BROKEN PRIVATE REQUESTS');
    await reviewOpen.click(); await expect(cleanupNotice).toHaveAttribute('role', 'alert'); await languageCheck(cleanupNotice, /Nothing was changed/); await expect(review).toHaveCount(0);
    await page.screenshot({ path: path.join(output, name + '-damaged-queue.png') });

    await goto('/report?targetType=profile&targetId=2');
    await page.getByTestId('report-reason-spam').click({ timeout: 40000 }); await page.getByTestId('report-details').fill('Retain my report text.');
    await page.getByTestId('report-submit').click(); const error = page.getByTestId('report-error');
    await expect(error).toBeVisible(); await languageCheck(error, /Nothing was changed/); await expect(success).toHaveCount(0);
    await expect(page.getByTestId('report-details')).toHaveValue('Retain my report text.'); await layout(error);
    await page.getByTestId('report-submit').click(); await expect(error).toBeVisible();
    assert.equal(await page.evaluate(() => localStorage.getItem(window.__moderationFixture.key)), 'BROKEN PRIVATE REQUESTS');
    await page.screenshot({ path: path.join(output, name + '-report-error.png') });

    await page.evaluate(() => localStorage.setItem(window.__moderationFixture.legacy, 'UNLINKED PRIVATE REQUESTS'));
    await goto('/settings-detail?section=delete-account'); await action.click(); await expect(notice).toHaveAttribute('role', 'alert');
    await languageCheck(notice, /Older requests/); await layout(notice);
    await reviewOpen.click(); await expect(cleanupNotice).toHaveAttribute('role', 'alert'); await languageCheck(cleanupNotice, /Older requests/); await expect(review).toHaveCount(0);
    const safe = await page.evaluate(() => { const f = window.__moderationFixture; return f.foreign.every(key => !f.reads.includes(key) && f.get.call(localStorage, key) === 'FOREIGN PRIVATE REQUESTS') && !f.reads.includes(f.legacy) && f.get.call(localStorage, f.legacy) === 'UNLINKED PRIVATE REQUESTS'; });
    assert.equal(safe, true); assert.doesNotMatch(await page.locator('body').innerText(), /PRIVATE REQUESTS/);
    await page.screenshot({ path: path.join(output, name + '-legacy-blocked.png') });
    assert.deepEqual(errors, []); assert.equal(remote.some(method => method !== 'GET'), false, 'A demo flow attempted a network write');
    return { name, status: 'PASS', dialogs: dialogs.length, networkWrites: 0, errors };
  } catch (error) { return { name, status: 'FAIL', detail: error.stack, errors }; }
  finally { await browser.close(); }
}

async function main() {
  fs.mkdirSync(output, { recursive: true }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const results = [], origin = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const args of [['webkit', 'en', 390, 844, 'light'], ['chromium', 'ckb', 360, 800, 'light'], ['chromium', 'en', 320, 568, 'midnight'], ['webkit', 'ckb', 430, 932, 'midnight'], ['webkit', 'en', 568, 320, 'light']]) {
      const result = await check(origin, ...args); results.push(result); console.log(JSON.stringify(result));
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
  const status = results.every(result => result.status === 'PASS') ? 'PASS' : 'FAIL';
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ status, results }, null, 2) + '\n'); process.exitCode = status === 'PASS' ? 0 : 1;
}
main().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
