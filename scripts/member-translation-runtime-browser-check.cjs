const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const { chromium, webkit } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const root = path.resolve(__dirname, '..');
const expo = path.join(root, 'rork-2026-main/expo');
const context = path.join(expo, 'contexts/MemberTranslationContext.tsx');
const ports = path.join(__dirname, 'fixtures/member-translation-runtime-ports.tsx');
async function bundle(enabled) {
  return (await esbuild.build({ entryPoints: [path.join(__dirname, 'fixtures/member-translation-runtime.tsx')], bundle: true,
    write: false, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'es2022',
    alias: { react: path.join(expo, 'node_modules/react'), 'react-dom': path.join(expo, 'node_modules/react-dom'),
      '@tanstack/react-query': path.join(expo, 'node_modules/@tanstack/react-query'), '@': expo,
      'react-native': ports, 'expo-router/react-navigation': ports, '@/contexts/AppAccessContext': ports, '@/lib/supabase/client': ports },
    define: { 'process.env.EXPO_PUBLIC_SUPABASE_URL': JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'),
      'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY': JSON.stringify('synthetic-public-key-not-a-credential'), 'process.env.NODE_ENV': '"development"' },
    plugins: [{ name: 'test-only-enablement', setup(build) {
      build.onLoad({ filter: /MemberTranslationContext\.tsx$/ }, args => {
        const source = fs.readFileSync(args.path, 'utf8');
        assert.match(source, /export const MEMBER_TRANSLATION_RUNTIME_ENABLED = false;/);
        return { contents: enabled ? source.replace('MEMBER_TRANSLATION_RUNTIME_ENABLED = false;', 'MEMBER_TRANSLATION_RUNTIME_ENABLED = true;') : source,
          loader: 'tsx', resolveDir: path.dirname(args.path) };
      });
    } }],
  })).outputFiles[0].text;
}
async function main() {
  const off = await bundle(false), on = await bundle(true), results = [], errors = [], external = [];
  const server = http.createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (request.url === '/off.js' || request.url === '/on.js') { response.setHeader('Content-Type', 'application/javascript'); response.end(request.url === '/off.js' ? off : on); }
    else { response.setHeader('Content-Type', 'text/html'); response.end('<html><body><div id="root"></div><script src="' + (request.url === '/off' ? '/off.js' : '/on.js') + '"></script></body></html>'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
      const browser = await engine.launch({ headless: true });
      try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        page.on('pageerror', error => errors.push({ engine: name, message: error.message }));
        await page.route('**/*', route => { if (route.request().url().startsWith(url)) return route.continue(); external.push(route.request().url()); return route.abort(); });
        await page.goto(url + '/off'); await page.getByTestId('state').waitFor();
        assert.equal(await page.getByTestId('state').textContent(), 'absent');
        assert.deepEqual(await page.evaluate(() => window.runtimeFixture.stats), { reads: 0, authSubscriptions: 0, authCleanups: 0, requests: 0, aborted: 0 });
        results.push({ engine: name, check: 'Actual shipping flag creates no runtime or auth/network effects', status: 'PASS' });
        await page.goto(url + '/on'); await page.waitForFunction(() => window.runtimeFixture.runtime?.session.getScope());
        await page.waitForFunction(() => window.runtimeFixture.field?.getSnapshot().phase === 'original');
        assert.equal(await page.evaluate(() => window.runtimeFixture.stats.authSubscriptions - window.runtimeFixture.stats.authCleanups), 1);
        assert.equal(await page.evaluate(() => window.runtimeFixture.listeners()), 3);
        results.push({ engine: name, check: 'StrictMode remount has one auth subscription and three AppState handlers', status: 'PASS' });
        await page.evaluate(async () => {
          const session = window.runtimeFixture.runtime.session;
          await session.refresh(); session.beginReview({ version: 'synthetic-v1', provider: 'cloudflare-workers-ai', locale: 'en', paragraphs: ['Synthetic disclosure only.'] }, 'en');
          if (!await session.grant()) throw new Error('Synthetic grant failed');
        });
        await page.waitForFunction(() => window.runtimeFixture.field?.getSnapshot().canTranslate === true);
        await page.evaluate(() => window.runtimeFixture.field.request());
        assert.equal(await page.getByTestId('state').textContent(), 'error');
        assert.match(await page.getByTestId('text').textContent(), /synthetic original/);
        results.push({ engine: name, check: 'Mounted field retains original on review-required gateway output', status: 'PASS' });
        await page.evaluate(() => { const f = window.runtimeFixture; f.hold(true); void f.field.request(); });
        await page.waitForFunction(() => window.runtimeFixture.field?.getSnapshot().phase === 'loading');
        await page.evaluate(() => window.runtimeFixture.focus(false));
        await page.waitForFunction(() => window.runtimeFixture.field === null);
        assert.equal(await page.getByTestId('text').textContent(), '');
        await page.evaluate(() => { window.runtimeFixture.hold(false); window.runtimeFixture.focus(true); });
        await page.waitForFunction(() => window.runtimeFixture.field?.getSnapshot().phase === 'original');
        results.push({ engine: name, check: 'Route blur cancels pending work and focus rebinds the current field', status: 'PASS' });
        for (const mode of ['background', 'native-blur']) {
          await page.evaluate(mode => { const f = window.runtimeFixture; mode === 'background' ? f.appState('background') : f.nativeFocus(false); }, mode);
          await page.waitForFunction(() => window.runtimeFixture.field === null);
          await page.evaluate(mode => { const f = window.runtimeFixture; mode === 'background' ? f.appState('active') : f.nativeFocus(true); }, mode);
          await page.waitForFunction(() => window.runtimeFixture.field?.getSnapshot().phase === 'original');
          assert.equal(await page.getByTestId('available').textContent(), 'false');
          await page.evaluate(() => window.runtimeFixture.runtime.session.refresh());
          await page.waitForFunction(() => window.runtimeFixture.field?.getSnapshot().canTranslate === true);
          results.push({ engine: name, check: `${mode} hides content and foreground requires fresh consent status`, status: 'PASS' });
        }
        await page.evaluate(() => window.runtimeFixture.query.setQueryData(['post', 'synthetic'], { revision: 2 }));
        await page.waitForFunction(() => window.runtimeFixture.previous && window.runtimeFixture.previous !== window.runtimeFixture.field);
        assert.equal(await page.evaluate(() => window.runtimeFixture.previous.getSnapshot().text), '');
        await page.evaluate(() => window.runtimeFixture.edit('The edited synthetic field.'));
        await page.waitForFunction(() => window.runtimeFixture.field?.getSnapshot().text === 'The edited synthetic field.');
        results.push({ engine: name, check: 'Query invalidation and edited original replace the field lease', status: 'PASS' });
        await page.evaluate(() => window.runtimeFixture.account(2));
        await page.waitForFunction(() => window.runtimeFixture.runtime?.session.getScope()?.memberId.endsWith('000002'));
        await page.evaluate(() => window.runtimeFixture.runtime.session.refresh());
        await page.waitForFunction(() => window.runtimeFixture.field?.getSnapshot().canTranslate === false);
        results.push({ engine: name, check: 'Account B never inherits account A consent', status: 'PASS' });
        await page.evaluate(() => window.runtimeFixture.unmount());
        assert.equal(await page.evaluate(() => window.runtimeFixture.stats.authSubscriptions - window.runtimeFixture.stats.authCleanups), 0);
        assert.equal(await page.evaluate(() => window.runtimeFixture.listeners()), 0);
        results.push({ engine: name, check: 'Unmount removes auth and AppState handlers', status: 'PASS' });
      } finally { await browser.close(); }
    }
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  const sources = [context, path.join(__dirname, 'fixtures/member-translation-runtime.tsx'), ports,
    ...['memberTranslationRuntime.ts','memberTranslationTransport.ts'].map(file => path.join(expo, 'lib/translation', file))];
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_REACT_LIFECYCLE_PASS', results,
    passedChecks: results.length, pageErrors: errors, externalRequests: external, activation: false, deployment: false,
    sources: sources.map(file => ({ path: path.relative(root, file).replaceAll('\\', '/'), sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') })),
    testSha256: crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
    limits: ['Real provider/field hooks, React StrictMode, TanStack Query and mobile-sized Chromium/WebKit. Supabase, AppState and focus are synthetic ports.',
      'Only an in-memory test bundle changes the enable flag. Product flag remains false; no real Auth, provider calls, deployment or physical-device acceptance.'] };
  fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-react-lifecycle-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
