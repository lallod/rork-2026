const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const root = path.resolve(__dirname, '..');
const expoRequire = createRequire(path.join(root, 'rork-2026-main/expo/package.json'));
const { chromium } = expoRequire('playwright');
const fixture = path.join(root, 'tmp/h07-premium-catalog-ui');
const claims = process.argv[2] === '--claims';
const releaseScope = process.argv[2] === '--release-scope';
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && (claims || releaseScope)));
const output = path.join(root, releaseScope ? 'docs/verification/a01-release-scope-2026-10-19/premium' : claims ? 'docs/verification/h07-benefit-claims-2026-10-19/premium' : 'docs/verification/h07-benefit-copy-2026-10-19');

async function main() {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const errors = [], externalRequests = [], cases = [];
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://127.0.0.1:61556' || !['/', '/fixture.js'].includes(url.pathname)) {
        externalRequests.push(url.href);
        return route.abort();
      }
      return route.fulfill({ contentType: url.pathname === '/' ? 'text/html' : 'text/javascript',
        body: fs.readFileSync(path.join(fixture, url.pathname === '/' ? 'index.html' : 'fixture.js')) });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    for (const width of [320, 390, 412, 430]) for (const language of ['en', 'ckb']) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`http://127.0.0.1:61556/?language=${language}`);
      const comparison = page.getByTestId('premium-feature-comparison');
      await comparison.waitFor();
      await page.evaluate(() => document.fonts.ready);
      const likes = page.getByTestId('premium-feature-daily-likes');
      assert.match(await likes.textContent(), /10/u);
      assert.ok((await likes.textContent()).includes(language === 'en' ? 'Unlimited' : '\u0628\u06ce \u0633\u0646\u0648\u0648\u0631'));
      assert.equal(await likes.locator('svg').count(), 0);
      const superlikes = page.getByTestId('premium-feature-daily-super-likes');
      assert.equal(await superlikes.getByText('3', { exact: true }).count(), 2);
      assert.equal(await superlikes.getByText('5', { exact: true }).count(), 0);
      const rewinds = page.getByTestId('premium-feature-rewinds');
      assert.equal(await rewinds.locator('svg.lucide-check').count(), 2);
      assert.equal(await rewinds.locator('svg.lucide-x').count(), 0);
      const receipts = page.getByTestId('premium-feature-read-receipts');
      assert.equal(await receipts.locator('svg.lucide-check').count(), 2);
      for (const id of ['priority-boosts', 'incognito-mode', 'priority-discovery']) {
        assert.equal(await page.getByTestId(`premium-unavailable-${id}`).count(), 0);
        assert.equal(await page.getByTestId(`premium-feature-${id}`).count(), 0);
      }
      for (const id of ['see-who-likes-you', 'advanced-filters']) {
        assert.equal(await page.getByTestId(`premium-unavailable-${id}`).count(), 1);
        assert.equal(await page.getByTestId(`premium-unavailable-${id}`).locator('svg').count(), 0);
      }
      assert.equal(await page.getByTestId('premium-period-monthly').count(), 1);
      assert.equal(await page.getByTestId('premium-period-annual').count(), 1);
      assert.equal(await page.getByText('DO NOT DISPLAY DATABASE PRICE').count(), 0);
      const overflow = await comparison.evaluate(element => [...element.querySelectorAll('[dir="auto"]')]
        .filter(child => child.clientWidth > 0 && child.scrollWidth > child.clientWidth + 1).map(child => child.textContent));
      assert.deepEqual(overflow, []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await comparison.scrollIntoViewIfNeeded();
      const screenshot = `comparison-${width}-${language}.png`;
      await comparison.screenshot({ path: path.join(output, screenshot) });
      cases.push({ width, language, status: 'PASS', screenshot });
    }
    for (const state of ['empty', 'unavailable']) {
      await page.goto(`http://127.0.0.1:61556/?state=${state}`);
      const subscribe = page.getByTestId('premium-subscribe');
      await subscribe.waitFor();
      assert.equal(await subscribe.getAttribute('aria-disabled'), 'true');
      if (state === 'empty') assert.equal(await page.getByTestId('premium-feature-comparison').count(), 0);
      cases.push({ state, status: 'PASS' });
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(externalRequests, []);
    const result = { status: 'PASS', cases, errors, externalRequests,
      scope: 'Actual Premium screen in isolated mobile-web fixture; no server, SDK, purchase or native-device acceptance.' };
    fs.writeFileSync(path.join(output, 'visual-results.json'), JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify({ status: 'PASS', cases: cases.length, output, errors, externalRequests }));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
