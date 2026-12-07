const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { catalogue } = require('./welcome-auth-locale-check.cjs');
const root = path.resolve(__dirname, '..');
const dist = path.resolve(root, process.env.WELCOME_DIST || 'tmp/welcome-polish-export-2026-09-27');
const output = path.resolve(root, process.env.WELCOME_OUTPUT || 'tmp/welcome-polish-mobile-2026-09-27');
const baseline = process.env.WELCOME_BASELINE === 'true';
const checkDocuments = process.env.WELCOME_DOCUMENT_LINKS === 'true';
const checkLabels = process.env.WELCOME_LABELS === 'true';
const translations = checkLabels ? catalogue() : null;
const publicOrigin = 'https://kurdlove-public.pages.dev';
const documentPaths = { terms: '/terms', privacy: '/privacy', guidelines: '/community-guidelines', support: '/support' };
let renderPublicSite;
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
const server = http.createServer((request, response) => {
  const target = path.resolve(dist, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
  if (!target.startsWith(dist + path.sep) && target !== dist) { response.writeHead(403).end(); return; }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(response);
});

async function enlargeText(page) {
  // Browser text enlargement is a layout stress check, not native Dynamic Type acceptance.
  await page.evaluate(() => {
    for (const element of document.querySelectorAll('div, span')) {
      if (element.dataset.fixtureEnlarged || ![...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim())) continue;
      const style = getComputedStyle(element);
      const fontSize = parseFloat(style.fontSize), lineHeight = style.lineHeight;
      element.dataset.fixtureEnlarged = 'true';
      element.style.fontSize = `${fontSize * 1.5}px`;
      if (lineHeight !== 'normal') element.style.lineHeight = `${parseFloat(lineHeight) * 1.5}px`;
    }
  });
}

async function check(origin, engine, width, height, language, theme, enlarged = false) {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch();
  const name = `${engine}-${width}x${height}-${language}-${theme}${enlarged ? '-large-text' : ''}`;
  const errors = [], writes = [];
  const t = value => translations.translate(value, undefined, language);
  const labels = [];
  let page;
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 900,
      hasTouch: width < 900, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme === 'midnight' ? 'dark' : 'light' });
    await context.routeWebSocket('**/*', socket => socket.close());
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && request.method() === 'GET') return route.continue();
      if (checkDocuments && url.origin === publicOrigin && Object.values(documentPaths).includes(url.pathname) && request.method() === 'GET') {
        if (request.headers().authorization || request.headers().referer || url.search || url.hash) errors.push('Public document request included private navigation context');
        return route.fulfill({ status: 200, contentType: 'text/html', body: renderPublicSite('', url.pathname) });
      }
      if (request.method() !== 'GET') { writes.push({ method: request.method(), path: url.pathname }); return route.abort(); }
      return route.fulfill({ status: 200, json: [] });
    });
    await context.addInitScript(({ language, theme }) => {
      localStorage.setItem('app_language', language); localStorage.setItem('app_theme', theme);
    }, { language, theme });
    page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/welcome', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('welcome-create-account')).toBeVisible({ timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    if (checkLabels) {
      const heroLabel = t('Kurdish couple overlooking a mountain landscape');
      await expect(page.getByTestId('welcome-hero').getByRole('img', { name: heroLabel, exact: true })).toBeVisible();
      labels.push(heroLabel);
    }
    if (!baseline) await expect(page.getByTestId('welcome-screen')).toHaveCSS('background-color', theme === 'midnight' ? 'rgb(16, 23, 19)' : 'rgb(245, 247, 244)');
    if (enlarged) await enlargeText(page);
    const metrics = await page.evaluate(() => {
      const button = document.querySelector('[data-testid="welcome-create-account"]');
      const login = document.querySelector('[data-testid="welcome-login"]');
      const hero = document.querySelector('[data-testid="welcome-hero"]') || button.parentElement.parentElement.parentElement;
      const title = document.querySelector('[data-testid="welcome-hero-title"]') || [...hero.querySelectorAll('div')].find(node => parseFloat(getComputedStyle(node).fontSize) >= 40 && node.textContent.length < 100);
      const box = element => { const rect = element.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom }; };
      return { primary: box(button), login: box(login), hero: box(hero), title: title ? box(title) : null,
        primaryText: button.textContent, titleText: title?.textContent, scrollOverflow: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    await page.screenshot({ path: path.join(output, name + '-welcome.png') });
    assert.equal(metrics.scrollOverflow, false, 'No horizontal viewport overflow');
    if (!baseline) {
      for (const control of [metrics.primary, metrics.login]) {
        assert.ok(control.height >= 48 && control.width >= 48, 'Touch targets remain at least 48 points');
        assert.ok(control.x >= 0 && control.x + control.width <= width + 1, 'Actions remain within the viewport');
      }
      if (!enlarged && width <= 430 && height > width) {
        assert.ok(metrics.primary.height <= 68, 'Primary action must not become a tall three-line button');
        assert.ok(metrics.title.height <= 145, 'Welcome title leaves room for the photograph');
      }
      const clippedHeroText = await page.getByTestId('welcome-hero').evaluate(hero => {
        const bounds = hero.getBoundingClientRect(), clipped = [];
        const walker = document.createTreeWalker(hero, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (!node.textContent.trim()) continue;
          const range = document.createRange(); range.selectNodeContents(node);
          if ([...range.getClientRects()].some(rect => rect.left < bounds.left - 2 || rect.right > bounds.right + 2 || rect.bottom > bounds.bottom + 2)) clipped.push(node.textContent);
        }
        return clipped;
      });
      assert.deepEqual(clippedHeroText, [], 'Hero text stays inside its container, including enlarged text');
      await page.getByTestId('welcome-create-account').click();
      await expect(page).toHaveURL(/\/auth$/);
      if (checkLabels) {
        const label = t('Your Kurdish story starts here.');
        await expect(page.getByRole('img', { name: label, exact: true })).toBeVisible();
        labels.push(label);
        await page.screenshot({ path: path.join(output, name + '-register.png') });
        await page.getByTestId('auth-accept-core-policies').click();
        await page.getByTestId('auth-accept-sensitive-data').click();
        await page.getByTestId('auth-register-email-start').click();
        await page.getByTestId('auth-display-name').fill('Local fixture');
        for (const [scene, next] of [
          ['Let people meet the real you.', true],
          ['Age filters need your full birthday.', false],
        ]) {
          await expect(page.getByRole('img', { name: t(scene), exact: true })).toBeVisible();
          labels.push(t(scene));
          if (next) await page.getByTestId('auth-register-next-step').click();
        }
        await page.getByTestId('auth-birthdate-year').click();
        await page.getByTestId('auth-birthdate-year-option-1995').click();
        await page.getByTestId('auth-register-next-step').click();
        await expect(page.getByRole('img', { name: t('Create your account.'), exact: true })).toBeVisible();
        labels.push(t('Create your account.'));
        // This isolated context stops before entering credentials or submitting registration.
      }
      await page.goto(origin + '/welcome');
      await page.getByTestId('welcome-login').click();
      await expect(page).toHaveURL(/\/auth\?mode=login/);
      if (checkLabels) {
        const label = t('Welcome back to KurdLove.');
        await expect(page.getByRole('img', { name: label, exact: true })).toBeVisible();
        labels.push(label);
        await page.screenshot({ path: path.join(output, name + '-login.png') });
      }
      await page.goto(origin + '/welcome');
      for (const slug of ['dating', 'services', 'events', 'safety']) {
        const card = page.getByTestId('welcome-read-more-welcome-' + slug);
        const title = slug[0].toUpperCase() + slug.slice(1);
        if (checkLabels) {
          const label = t(`Read more about ${t(title)}`);
          await expect(card).toHaveAttribute('aria-label', label);
          await expect(card.getByRole('img', { name: t(`${t(title)} in KurdLove`), exact: true })).toHaveCount(1);
          labels.push(label);
        }
        await card.click();
        const modal = page.getByTestId('welcome-feature-modal');
        await expect(modal).toBeVisible();
        if (checkLabels) {
          const label = t(`${t(title)} in KurdLove`);
          await expect(modal.getByRole('img', { name: label, exact: true })).toBeVisible();
          labels.push(label);
        }
        await expect.poll(() => modal.evaluate(element => {
          for (let parent = element; parent; parent = parent.parentElement) {
            if (Number(getComputedStyle(parent).opacity) < 1) return false;
          }
          return document.getAnimations().every(animation => animation.playState !== 'running');
        })).toBe(true);
        if (enlarged) await enlargeText(page);
        const box = await modal.boundingBox();
        assert.ok(box.y >= 0 && box.y + box.height <= height + 1, 'Feature details fit the viewport');
        const close = page.getByTestId('welcome-feature-close');
        await close.scrollIntoViewIfNeeded();
        await expect(close).toBeVisible();
        const closeBox = await close.boundingBox();
        assert.ok(closeBox.height >= 48 && closeBox.y >= 0 && closeBox.y + closeBox.height <= height + 1);
        if (slug === 'dating') await page.screenshot({ path: path.join(output, name + '-details.png') });
        await close.click(); await expect(modal).toHaveCount(0);
      }
      await page.getByTestId('welcome-read-more-welcome-dating').click();
      await page.getByTestId('welcome-feature-start').click();
      await expect(page).toHaveURL(/\/auth$/);
      await expect(page.getByTestId('welcome-feature-modal')).toHaveCount(0);
      if (checkLabels) {
        await page.goto(origin + '/welcome');
        for (const target of [language === 'en' ? 'ckb' : 'en', language]) {
          await page.getByTestId('welcome-language-toggle').click();
          const localized = text => translations.translate(text, undefined, target);
          await expect(page.getByTestId('welcome-hero').getByRole('img', {
            name: localized('Kurdish couple overlooking a mountain landscape'), exact: true,
          })).toBeVisible();
          await expect(page.getByTestId('welcome-read-more-welcome-events')).toHaveAttribute('aria-label',
            localized(`Read more about ${localized('Events')}`));
        }
      }
      if (checkDocuments) {
        await page.goto(origin + '/welcome');
        await expect(page.getByTestId('welcome-create-account')).toBeVisible();
        if (enlarged) await enlargeText(page);
        await page.getByTestId('welcome-document-support').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(output, name + '-footer.png') });
        for (const [id, documentPath] of Object.entries(documentPaths)) {
          const link = page.getByTestId('welcome-document-' + id);
          await expect(link).toHaveAttribute('href', publicOrigin + documentPath);
          await expect(link).toHaveAttribute('target', '_blank');
          assert.match(await link.getAttribute('rel'), /noopener/);
          assert.match(await link.getAttribute('rel'), /noreferrer/);
          const bounds = await link.boundingBox();
          assert.ok(bounds.width >= 48 && bounds.height >= 48);
          assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
          const opened = context.waitForEvent('page');
          if (width >= 900 && id === 'terms') { await link.focus(); await page.keyboard.press('Enter'); }
          else await link.click();
          const documentPage = await opened;
          await documentPage.waitForLoadState('domcontentloaded');
          assert.equal(documentPage.url(), publicOrigin + documentPath);
          assert.equal(await documentPage.evaluate(() => window.opener === null), true);
          assert.equal(await documentPage.evaluate(() => document.referrer), '');
          await expect(documentPage.locator('h1')).toBeVisible();
          await documentPage.close();
          await expect(page).toHaveURL(origin + '/welcome');
          await expect(page.locator('html')).toHaveAttribute('lang', language);
        }
        await expect(page.getByText('Instagram', { exact: true })).toHaveCount(0);
        await expect(page.getByText('TikTok', { exact: true })).toHaveCount(0);
        if (language === 'ckb') await expect(page.getByText('بەڵگەنامە گشتییەکان لە ئێستادا بە زمانی ئینگلیزی بەردەستن.', { exact: true })).toBeVisible();
      }
    }
    assert.deepEqual(errors, []); assert.deepEqual(writes, []);
    return { name, status: 'PASS', mode: baseline ? 'before-measurement' : 'verified', ...metrics, documentLinks: checkDocuments ? 4 : 0, labels, realNetworkWrites: 0 };
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(output, name + '-failure.png') });
    return { name, status: 'FAIL', detail: error.message, errors, writes };
  } finally { await browser.close(); }
}

async function main() {
  if (checkDocuments) ({ renderPublicSite } = await import(pathToFileURL(path.join(root, 'scripts/lib/kurdlove-public-site.mjs')).href));
  fs.mkdirSync(output, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`, results = [];
  try {
    for (const [engine, width, height, enlarged] of [
      ['webkit', 390, 844, false], ['chromium', 360, 800, false], ['chromium', 320, 568, false],
      ['webkit', 844, 390, false], ['chromium', 1440, 1000, false], ['chromium', 320, 568, true],
    ]) {
      if (process.env.WELCOME_WIDTH && width !== Number(process.env.WELCOME_WIDTH)) continue;
      for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
        if (process.env.WELCOME_LANGUAGE && language !== process.env.WELCOME_LANGUAGE) continue;
        const result = await check(origin, engine, width, height, language, theme, enlarged);
        results.push(result); console.log(JSON.stringify(result));
      }
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
  const status = results.length > 0 && results.every(result => result.status === 'PASS') ? 'PASS' : 'FAIL';
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ status, results }, null, 2) + '\n');
  process.exitCode = status === 'PASS' ? 0 : 1;
}
main().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
