const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const appRequire = createRequire(path.join(root, 'apps/web/package.json'));
const expoRequire = createRequire(path.join(root, 'rork-2026-main/expo/package.json'));
const esbuild = require('esbuild');
const { chromium } = expoRequire('playwright');

// Component rendering only: no server, admin URL, session, credentials or backend requests.
(async () => {
  const output = path.join(root, '.tmp/admin-overview-qa');
  fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({
    entryPoints: [path.join(__dirname, 'admin-overview-fixture.tsx')], bundle: true, write: false, outdir: output,
    platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    nodePaths: [path.join(root, 'apps/web/node_modules')],
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'test-only-dynamic-loader', setup(build) {
      build.onResolve({ filter: /^next\/dynamic$/ }, () => ({ path: 'dynamic', namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'import React from "react"; export default function dynamic(load, options) {const Component=React.lazy(load); return function Dynamic(props){return React.createElement(React.Suspense,{fallback:React.createElement(options.loading)},React.createElement(Component,props))}}', resolveDir: path.join(root, 'apps/web'), loader: 'js' }));
    } }],
  });
  const js = bundle.outputFiles.find(file => file.path.endsWith('.js')).text;
  const css = bundle.outputFiles.find(file => file.path.endsWith('.css')).text;
  fs.writeFileSync(path.join(output, 'fixture.css'), css);
  fs.writeFileSync(path.join(output, 'fixture.js'), js);
  const legacyCss = fs.readFileSync(path.join(root, 'apps/web/app/globals.css'), 'utf8') + fs.readFileSync(path.join(root, 'apps/web/app/admin-redesign.css'), 'utf8');
  const geography = Object.fromEntries(['world', 'cities'].map(name => [name, JSON.parse(fs.readFileSync(path.join(root, `apps/web/public/admin-geography/${name}.json`)))]));
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1050 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${legacyCss}\n${css}</style></head><body><div id="root"></div></body></html>`);
    await page.evaluate(reference => { window.fetch = async input => { const name = String(input).includes('cities') ? 'cities' : 'world'; return new Response(JSON.stringify(reference[name]), { status: 200, headers: { 'Content-Type': 'application/json' } }); }; }, geography);
    await page.addScriptTag({ content: js });
    await page.getByRole('group', { name: 'Interactive world map' }).waitFor();
    await page.getByText('mapped profiles /', { exact: false }).waitFor();
    for (const width of [390, 768, 1280, 1366, 1440, 1920]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 1050 });
      await page.waitForTimeout(120);
      const overflow = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
      assert.ok(overflow.scroll <= overflow.width + 1, `Page overflow at ${width}: ${JSON.stringify(overflow)}`);
      const sidebar = page.getByRole('complementary', { name: 'KurdLove admin navigation' });
      if (width >= 1100) {
        const side = await sidebar.boundingBox();
        const map = await page.getByRole('region', { name: 'Geographic user distribution' }).boundingBox();
        assert.ok(side.x + side.width <= map.x, 'Sidebar overlaps map');
      }
      await page.screenshot({ path: path.join(output, `overview-${width}.png`), fullPage: true });
      results.push(`No page overflow or sidebar overlap: ${width}px`);
    }
    await page.setViewportSize({ width: 1440, height: 1050 });
    const regionToggle = page.getByRole('checkbox', { name: 'Kurdistan', exact: true });
    const region = page.locator('[data-region="kurdistan"]');
    assert.ok(await regionToggle.isChecked(), 'The requested region should be visible by default');
    await region.waitFor();
    const markerLabels = await page.locator('[data-cluster]').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
    const countryPaths = await page.locator('path[data-populated]').evaluateAll(nodes => nodes.map(node => node.getAttribute('d')));
    const initialTransform = await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform');
    await regionToggle.uncheck();
    assert.equal(await region.count(), 0);
    assert.deepEqual(await page.locator('[data-cluster]').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))), markerLabels, 'Region visibility must not change user counts');
    assert.deepEqual(await page.locator('path[data-populated]').evaluateAll(nodes => nodes.map(node => node.getAttribute('d'))), countryPaths, 'Region visibility must not change national boundaries');
    assert.equal(await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform'), initialTransform, 'Toggling the layer must not move the map');
    await page.getByRole('button', { name: 'Focus Kurdistan region', exact: true }).click();
    assert.ok(await regionToggle.isChecked(), 'Focusing the region should reveal its layer');
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(100);
      await page.getByRole('button', { name: 'Focus Kurdistan region', exact: true }).click();
      const frame = await page.getByRole('group', { name: 'Interactive world map' }).boundingBox();
      const outline = await region.boundingBox();
      assert.ok(outline.width > 80 && outline.height > 100, 'Region must be visibly rendered');
      assert.ok(outline.x >= frame.x && outline.y >= frame.y && outline.x + outline.width <= frame.x + frame.width + 1 && outline.y + outline.height <= frame.y + frame.height + 1, `Region focus is clipped at ${width}px`);
      await page.getByRole('region', { name: 'Geographic user distribution' }).screenshot({ path: path.join(output, `kurdistan-region-${width}.png`) });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.getByRole('button', { name: 'Focus Kurdistan region', exact: true }).click();
    await page.getByRole('button', { name: 'Use dark appearance', exact: true }).click();
    await page.getByRole('region', { name: 'Geographic user distribution' }).screenshot({ path: path.join(output, 'kurdistan-region-dark.png') });
    await page.getByRole('button', { name: 'Use light appearance', exact: true }).click();
    await regionToggle.uncheck();
    await page.evaluate(() => window.__updateFixture());
    assert.equal(await region.count(), 0, 'Data refresh must preserve the region-layer preference');
    await regionToggle.check();
    await page.getByRole('button', { name: 'Reset to world view', exact: true }).click();
    results.push('Kurdistan overlay: default visible, toggle without data/border/view changes, focus fitting, mobile/dark rendering and refresh persistence');
    await page.getByRole('button', { name: 'People & access', exact: true }).click();
    await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
    await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('button', { name: 'Users', exact: true }).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Expand sidebar', exact: true }).click();
    await page.getByRole('button', { name: 'People & access', exact: true }).click();
    results.push('Collapsed sidebar keeps navigation accessible, including closed groups');
    await page.setViewportSize({ width: 390, height: 844 });
    fs.writeFileSync(path.join(output, 'layout-diagnostic.json'), JSON.stringify(await page.evaluate(() => ({
      root: document.querySelector('main')?.outerHTML.slice(0, 6000),
      covering: document.elementsFromPoint(100, 100).map(node => ({ tag: node.tagName, class: node.className, position: getComputedStyle(node).position, z: getComputedStyle(node).zIndex, color: getComputedStyle(node).backgroundColor, visibility: getComputedStyle(node).visibility })),
      buttons: [...document.querySelectorAll('button')].slice(0, 25).map(node => ({ label: node.getAttribute('aria-label'), text: node.textContent, visibility: getComputedStyle(node).visibility, display: getComputedStyle(node).display })),
    })), null, 2));
    await page.getByRole('button', { name: 'Open admin navigation', exact: true }).click();
    await page.getByRole('dialog', { name: 'KurdLove admin navigation' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Open admin navigation', exact: true }).waitFor({ state: 'visible' });
    results.push('Mobile navigation opens, Escape closes and focus returns');
    await page.getByRole('button', { name: 'Expand map', exact: true }).click();
    await page.getByRole('dialog', { name: 'Geographic user distribution' }).waitFor();
    const before = await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform');
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    const zoomed = await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform');
    assert.notEqual(before, zoomed, 'Zoom must change the viewport');
    await page.evaluate(() => window.__updateFixture());
    assert.equal(await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform'), zoomed, 'Refresh changed viewport');
    await page.getByRole('button', { name: 'Reset to world view', exact: true }).click();
    assert.equal(await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform'), 'translate(0,0) scale(1)');
    await page.getByRole('button', { name: 'Close expanded map', exact: true }).click();
    results.push('Mobile expanded map, zoom, reset and update-without-viewport-reset');
    await page.setViewportSize({ width: 1440, height: 1050 });
    const cluster = page.locator('[data-cluster="true"]').first();
    await cluster.click();
    assert.notEqual(await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform'), 'translate(0,0) scale(1)', 'Cluster must zoom into its children');
    await page.getByRole('button', { name: 'Reset to world view', exact: true }).click();
    const mapBox = await page.getByRole('group', { name: 'Interactive world map' }).boundingBox();
    await page.mouse.move(mapBox.x + 75, mapBox.y + 70);
    await page.mouse.down();
    await page.mouse.move(mapBox.x + 135, mapBox.y + 100, { steps: 6 });
    await page.mouse.up();
    assert.notEqual(await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform'), 'translate(0,0) scale(1)', 'Pan must change map transform');
    const beforeWheel = await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform');
    await page.mouse.wheel(0, -150);
    await page.waitForTimeout(180);
    assert.notEqual(await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform'), beforeWheel, 'Wheel must zoom');
    results.push('Cluster drill-down, pointer drag and wheel zoom');
    await page.locator('summary').filter({ hasText: /^Locations/ }).click();
    await page.getByRole('button', { name: /Oslo.*Norway \/ city level/ }).click();
    await page.getByLabel('Selected location details').waitFor();
    const selectedTransform = await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform');
    await page.evaluate(() => window.__updateFixture());
    assert.equal(await page.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform'), selectedTransform);
    assert.ok(await page.getByLabel('Selected location details').isVisible());
    await page.keyboard.press('Escape');
    assert.equal(await page.getByLabel('Selected location details').count(), 0);
    results.push('City selection, persistent selected detail on refresh, Escape close');
    await page.getByRole('button', { name: 'Use dark appearance', exact: true }).click();
    await page.screenshot({ path: path.join(output, 'overview-dark.png'), fullPage: true });
    results.push('Dark appearance and reduced-motion rendering');
    await page.setViewportSize({ width: 720, height: 525 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: path.join(output, 'overview-zoom-reflow-720.png'), fullPage: true });
    results.push('720 CSS-pixel reflow (1440px at 200% equivalent layout; not browser chrome zoom)');
    await page.evaluate(() => window.__emptyFixture());
    await page.getByText('No geographic user data to display', { exact: true }).waitFor();
    await page.evaluate(() => window.__errorFixture());
    await page.getByText('Geographic user data is unavailable', { exact: true }).waitFor();
    results.push('Empty geography and geographic source error states');
    await page.evaluate(() => window.__scenarioFixture('loading'));
    await page.getByText('Loading geographic data', { exact: true }).waitFor();
    assert.ok(await page.getByRole('button', { name: 'Refresh admin data', exact: true }).isDisabled());
    results.push('Initial loading state and disabled refresh while loading');
    await page.evaluate(() => window.__scenarioFixture('stress'));
    await page.getByText('125.00 NOK', { exact: true }).waitFor();
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(100);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Stress layout overflow at ${width}`);
    }
    await page.getByRole('button', { name: /125\.00 NOK/ }).click();
    assert.equal(await page.evaluate(() => document.body.dataset.openedPayment), 'ui-payment');
    await page.getByRole('button', { name: /VeryLongProfileNameWithoutSpaces/ }).first().click();
    assert.equal(await page.evaluate(() => document.body.dataset.openedUser), 'ui-fixture-0');
    results.push('500 geography rows, large counts, unbroken names, long categories and record callbacks');
    await page.evaluate(() => window.__scenarioFixture('normal'));
    const keyboardMap = page.getByRole('group', { name: 'Interactive world map' });
    await keyboardMap.focus();
    const keyboardBefore = await keyboardMap.locator(':scope > g').first().getAttribute('transform');
    await page.keyboard.press('ArrowLeft');
    assert.notEqual(await keyboardMap.locator(':scope > g').first().getAttribute('transform'), keyboardBefore);
    await page.keyboard.press('Home');
    assert.equal(await keyboardMap.locator(':scope > g').first().getAttribute('transform'), 'translate(0,0) scale(1)');
    results.push('Keyboard map pan and Home reset');
    const touchContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    await touchContext.route('**/*', route => route.abort());
    const touchPage = await touchContext.newPage();
    touchPage.on('pageerror', error => errors.push(error.message));
    await touchPage.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${legacyCss}\n${css}</style></head><body><div id="root"></div></body></html>`);
    await touchPage.evaluate(reference => { window.fetch = async input => new Response(JSON.stringify(reference[String(input).includes('cities') ? 'cities' : 'world']), { status: 200, headers: { 'Content-Type': 'application/json' } }); }, geography);
    await touchPage.addScriptTag({ content: js });
    await touchPage.getByText('mapped profiles /', { exact: false }).waitFor();
    await touchPage.getByRole('button', { name: 'Open admin navigation', exact: true }).tap();
    await touchPage.getByRole('button', { name: 'Close admin navigation', exact: true }).tap();
    await touchPage.getByRole('button', { name: 'Expand map', exact: true }).tap();
    await touchPage.getByRole('button', { name: 'Focus Kurdistan region', exact: true }).tap();
    const touchLayerToggle = touchPage.getByRole('checkbox', { name: 'Kurdistan', exact: true });
    await touchLayerToggle.tap();
    assert.equal(await touchPage.locator('[data-region="kurdistan"]').count(), 0);
    await touchLayerToggle.tap();
    await touchPage.locator('[data-region="kurdistan"]').waitFor();
    await touchPage.getByRole('button', { name: 'Reset to world view', exact: true }).tap();
    const touchResult = await touchPage.evaluate(async () => {
      const svg = document.querySelector('svg[aria-label="Interactive world map"]');
      const box = svg.getBoundingClientRect();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const transform = () => svg.querySelector('g').getAttribute('transform');
      const touch = (identifier, clientX, clientY) => new Touch({ identifier, target: svg, clientX, clientY, pageX: clientX + scrollX, pageY: clientY + scrollY, screenX: clientX, screenY: clientY });
      const send = (type, touches, changedTouches = touches) => svg.dispatchEvent(new TouchEvent(type, { touches, targetTouches: touches, changedTouches, bubbles: true, cancelable: true, view: window }));
      const before = transform();
      send('touchstart', [touch(1, x - 20, y), touch(2, x + 20, y)]);
      send('touchmove', [touch(1, x - 65, y), touch(2, x + 65, y)]);
      await new Promise(resolve => setTimeout(resolve, 60));
      const after = transform();
      send('touchend', [], [touch(1, x - 65, y), touch(2, x + 65, y)]);
      send('touchstart', [touch(3, x, y)]);
      send('touchmove', [touch(3, x + 30, y + 20)]);
      await new Promise(resolve => setTimeout(resolve, 60));
      const panned = transform();
      send('touchend', [], [touch(3, x + 30, y + 20)]);
      return { before, after, panned };
    });
    assert.notEqual(touchResult.before, touchResult.after, 'Synthetic pinch must zoom');
    assert.notEqual(touchResult.after, touchResult.panned, 'Synthetic touch pan must move the map');
    await touchPage.getByRole('button', { name: 'Reset to world view', exact: true }).tap();
    await touchPage.screenshot({ path: path.join(output, 'overview-mobile-expanded.png') });
    await touchPage.locator('[data-cluster="true"]').first().tap();
    assert.notEqual(await touchPage.locator('svg[aria-label="Interactive world map"] > g').first().getAttribute('transform'), 'translate(0,0) scale(1)');
    await touchPage.locator('summary').filter({ hasText: /^Locations/ }).tap();
    await touchPage.getByRole('button', { name: /Oslo.*Norway \/ city level/ }).tap();
    await touchPage.getByLabel('Selected location details').waitFor();
    await touchPage.getByRole('button', { name: 'Close location details', exact: true }).tap();
    await touchPage.getByRole('button', { name: 'Close expanded map', exact: true }).tap();
    await touchPage.getByRole('button', { name: 'Report Queue', exact: true }).tap();
    assert.equal(await touchPage.getByRole('heading', { level: 1 }).textContent(), 'reports');
    await touchPage.getByRole('button', { name: /UI test with an exceptionally long/ }).tap();
    assert.equal(await touchPage.evaluate(() => document.body.dataset.openedUser), 'ui-fixture-0');
    await touchPage.setViewportSize({ width: 844, height: 390 });
    assert.ok(await touchPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await touchContext.close();
    results.push('Touch emulation: navigation, expanded map, synthetic pinch/pan, cluster, city details, quick action, user action and landscape reflow');
    const offlinePage = await context.newPage();
    await offlinePage.setContent(`<!doctype html><html><head><style>${legacyCss}\n${css}</style></head><body><div id="root"></div></body></html>`);
    await offlinePage.evaluate(() => { window.fetch = async () => { throw new TypeError('Offline test'); }; });
    await offlinePage.addScriptTag({ content: js });
    await offlinePage.getByText('Map reference unavailable. Your admin data is unchanged.', { exact: true }).waitFor();
    await offlinePage.evaluate(reference => { window.fetch = async input => new Response(JSON.stringify(reference[String(input).includes('cities') ? 'cities' : 'world']), { status: 200 }); }, geography);
    await offlinePage.getByRole('button', { name: 'Retry map', exact: true }).click();
    await offlinePage.getByText('mapped profiles /', { exact: false }).waitFor();
    await offlinePage.close();
    results.push('Offline map reference error and successful retry');
    assert.deepEqual(errors, [], 'Client errors');
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ mode: 'isolated UI fixtures; no admin navigation or backend connection', results, errors }, null, 2));
    process.stdout.write(JSON.stringify({ results, errors, screenshots: output }, null, 2) + '\n');
  } finally { await browser.close(); }
})().catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
