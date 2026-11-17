const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
// These screenshots intentionally include unresolved font requests.
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = '1';
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.env.LANGUAGE_STARTUP_DIST || 'tmp/language-startup-final-export-2026-09-27');
const output = path.resolve(root, process.env.LANGUAGE_STARTUP_OUTPUT || 'tmp/language-startup-mobile-2026-09-27');
const baseline = process.env.LANGUAGE_STARTUP_BASELINE === 'true';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((request, response) => {
  const target = path.resolve(dist, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  if (!target.startsWith(dist + path.sep) && target !== dist) { response.writeHead(403).end(); return; }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream'); fs.createReadStream(file).pipe(response);
});
async function check(origin, engine, width, height, mode) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch();
  const name = `${engine}-${width}x${height}-${mode}`, errors = [], writes = [];
  let page, releaseFonts, fontsReleased = false;
  const heldFonts = new Promise(resolve => { releaseFonts = () => { fontsReleased = true; resolve(); }; });
  const language = mode.startsWith('english') || mode === 'write-failure' || mode === 'read-failure' ? 'en' : 'ckb';
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.routeWebSocket('**/*', socket => socket.close());
    let fontRequests = 0;
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') {
        if (/\/(Rudaw-Regular|NotoSansArabic-Bold)[^.]*\.[^/]*ttf$/.test(url.pathname)) {
          fontRequests++;
          if (mode === 'font-failure') return route.abort();
          if (mode.includes('held-font')) await heldFonts;
        }
        return route.continue();
      }
      if (request.method() !== 'GET') { writes.push({ method: request.method(), path: url.pathname }); return route.abort(); }
      return route.fulfill({ status: 200, json: [] });
    });
    await context.addInitScript(({ language, mode }) => {
      localStorage.setItem('app_language', language); localStorage.setItem('app_theme', 'kurdlove');
      const read = Storage.prototype.getItem, write = Storage.prototype.setItem;
      if (mode === 'read-failure') Storage.prototype.getItem = function(key) { if (key === 'app_language') throw Error('Fixture language storage unavailable'); return read.call(this, key); };
      if (mode === 'write-failure') Storage.prototype.setItem = function(key, value) { if (key === 'app_language') throw Error('Fixture language quota exceeded'); return write.call(this, key, value); };
      window.__startupFrames = [];
      window.__protectedScreenSeen = false;
      window.__verifiedFontLoads = [];
      const loadFont = FontFaceSet.prototype.load;
      FontFaceSet.prototype.load = function(...args) {
        const result = loadFont.apply(this, args);
        result.then(faces => window.__verifiedFontLoads.push({ descriptor: args[0], at: performance.now(), statuses: faces.map(face => face.status) }), () => undefined);
        return result;
      };
      function sample() {
        if (document.querySelector('[data-testid="bottom-nav-chat"], [data-testid="chat-composer"]')) window.__protectedScreenSeen = true;
        const button = document.querySelector('[data-testid="welcome-header-join"]');
        if (button && window.__startupFrames.length < 20) {
          window.__startupFrames.push({ at: performance.now(), lang: document.documentElement.lang, text: button.textContent,
            font: getComputedStyle(button.lastElementChild || button).fontFamily,
            verifiedLoads: [...window.__verifiedFontLoads],
            faces: [...document.fonts].filter(face => /RudawRegular|SoraniBold/.test(face.family)).map(face => ({ family: face.family, status: face.status })) });
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    }, { language, mode });
    page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    const route = mode === 'guest-private-route' ? '/messages' : mode === 'recovery-route' ? '/auth?mode=recovery' : '/welcome';
    await page.goto(origin + route, { waitUntil: 'domcontentloaded' });
    if (mode === 'recovery-route') {
      await expect(page.getByTestId('auth-recovery-header')).toBeVisible({ timeout: 20000 });
      await expect(page.getByTestId('auth-recovery-update')).toBeDisabled();
      assert.equal(new URL(page.url()).searchParams.get('mode'), 'recovery');
      assert.equal(await page.evaluate(() => window.__protectedScreenSeen), false);
      await page.screenshot({ path: path.join(output, name + '-ready.png') });
      assert.deepEqual(errors, []); assert.deepEqual(writes, []);
      return { name, status: 'PASS', unverifiedPasswordUpdate: 'disabled', realNetworkWrites: 0, errors };
    }
    const join = page.getByTestId('welcome-header-join');
    if (mode.includes('held-font')) {
      await expect.poll(() => fontRequests, { timeout: 20000 }).toBeGreaterThan(0);
      if (language === 'ckb') {
        if (baseline) {
          await expect(join).toBeVisible(); await page.screenshot({ path: path.join(output, name + '-before.png') });
        }
        await expect(page.getByTestId('language-startup-state')).toBeVisible({ timeout: baseline ? 1000 : 2000 });
        await expect(join).toHaveCount(0); await page.screenshot({ path: path.join(output, name + '-waiting.png') });
        if (mode === 'sorani-held-font-timeout') {
          await expect(join).toBeVisible({ timeout: 8000 }); assert.equal(fontsReleased, false, 'Font timeout must open usable fallback');
          await page.screenshot({ path: path.join(output, name + '-fallback.png') });
        }
      } else {
        await expect(join).toBeVisible({ timeout: 15000 }); assert.equal(fontsReleased, false, 'English startup must not wait for Sorani fonts');
      }
      releaseFonts();
    }
    await expect(join).toBeVisible({ timeout: 20000 });
    if (mode === 'guest-private-route') {
      assert.equal(new URL(page.url()).pathname, '/welcome');
      assert.equal(await page.evaluate(() => window.__protectedScreenSeen), false);
    }
    await expect(page.getByTestId('language-startup-state')).toHaveCount(0);
    const expectedLanguage = mode === 'read-failure' ? 'en' : language;
    await expect(page.locator('html')).toHaveAttribute('lang', expectedLanguage);
    await expect(page.locator('html')).toHaveAttribute('dir', expectedLanguage === 'ckb' ? 'rtl' : 'ltr');
    await expect.poll(() => page.evaluate(() => window.__startupFrames.length)).toBeGreaterThan(0);
    const frames = await page.evaluate(() => window.__startupFrames);
    assert.ok(frames.every(frame => frame.lang === expectedLanguage), 'First visible screen must already use the stored language');
    if (expectedLanguage === 'ckb' && mode !== 'font-failure' && mode !== 'sorani-held-font-timeout') {
      assert.ok(frames.every(frame => /SoraniBold/.test(frame.font)), 'Sorani must use its loaded font on the first visible screen');
      // Later icon registration reparses Expo's shared CSS; check the actual completed loads.
      assert.ok(['RudawRegular', 'SoraniBold'].every(family => frames[0].verifiedLoads.some(load =>
        load.descriptor === `16px "${family}"` && load.statuses.length > 0 && load.statuses.every(status => status === 'loaded') && load.at <= frames[0].at)),
      'Both real font loads must complete before the first visible screen');
    }
    if (mode === 'font-failure' || mode === 'sorani-held-font-timeout') assert.ok(!/SoraniBold|RudawRegular/.test(frames[0].font), 'Unavailable fonts must use a readable system fallback');
    if (mode === 'write-failure') {
      await page.evaluate(() => { window.__startupReadyNode = document.querySelector('[data-testid="language-ready-state"]'); });
      await page.getByTestId('welcome-language-toggle').click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'ckb');
      await expect(page.getByText('زمانەکە پاشەکەوت نەکرا', { exact: true })).toBeVisible();
      assert.equal(await page.evaluate(() => localStorage.getItem('app_language')), 'en');
      assert.equal(await page.evaluate(() => window.__startupReadyNode === document.querySelector('[data-testid="language-ready-state"]')), true);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: path.join(output, name + '-ready.png') });
    assert.deepEqual(errors, []); assert.deepEqual(writes, []);
    return { name, status: 'PASS', firstVisibleMs: Math.round(frames[0].at), firstVisibleLanguage: frames[0].lang,
      firstVisibleFont: frames[0].font, realNetworkWrites: 0, errors };
  } catch (error) {
    if (page) { await page.screenshot({ path: path.join(output, name + '-failure.png') }); fs.writeFileSync(path.join(output, name + '-failure.txt'), await page.locator('body').innerText()); }
    return { name, status: 'FAIL', detail: error.message, firstFrame: page ? await page.evaluate(() => window.__startupFrames?.[0]) : null, errors, writes };
  } finally { releaseFonts(); await browser.close(); }
}
async function main() {
  fs.mkdirSync(output, { recursive: true }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`, results = [];
  try {
    for (const [engine, width, height] of [['webkit', 390, 844], ['chromium', 360, 800], ['chromium', 320, 568]]) {
      if (process.env.LANGUAGE_STARTUP_ENGINE && engine !== process.env.LANGUAGE_STARTUP_ENGINE) continue;
      for (const mode of baseline ? ['sorani-held-font'] : ['sorani-normal', 'sorani-held-font', 'sorani-held-font-timeout', 'english-held-font', 'font-failure', 'read-failure', 'write-failure', 'guest-private-route', 'recovery-route']) {
        if (process.env.LANGUAGE_STARTUP_MODE && mode !== process.env.LANGUAGE_STARTUP_MODE) continue;
        const result = await check(origin, engine, width, height, mode); results.push(result); console.log(JSON.stringify(result));
      }
      if (baseline) break;
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
  const status = results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL';
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ status, results }, null, 2) + '\n'); process.exitCode = status === 'PASS' ? 0 : 1;
}
main().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
