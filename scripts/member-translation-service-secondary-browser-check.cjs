const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const esbuild = require('esbuild'), { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const receiptName=process.argv.includes('--synthetic-services-regression')?'synthetic-services-secondary-regression':'service-secondary';
const ports = path.join(__dirname, 'fixtures/member-translation-service-secondary-ports.tsx'), output = path.join(root, `tmp/b01-${receiptName}-2026-10-18`);
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const route = path.join(app, 'app/service-profile.tsx'), ast = ts.createSourceFile(route, fs.readFileSync(route, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['ServiceReviewBody', 'ServiceTagButton', 'normalizeServiceTagId'];
const code = `import React from 'react';import {View,StyleSheet,Platform} from 'react-native';
import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
import {useTheme,useLanguage} from ${JSON.stringify(ports)};
import {MemberTranslationField} from '@/components/translation/MemberTranslationField';
import {SyntheticServiceTranslation} from '@/components/translation/SyntheticServiceTranslation';
import {AiServiceMemberReviewTranslation} from '@/components/translation/AiServiceMemberReviewTranslation';
import {serviceTagLabel} from '@/lib/services/serviceTagLabel';\n` + ast.statements.filter(n =>
  ts.isFunctionDeclaration(n) && names.includes(n.name?.text) || ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(ast) === 'styles'))
  .map(n => 'export ' + n.getText(ast)).join('\n');
const files = ['scripts/fixtures/member-translation-service-secondary.tsx', 'scripts/fixtures/member-translation-service-secondary-ports.tsx', 'scripts/fixtures/member-translation-chat-context-ports.tsx',
  'scripts/fixtures/member-translation-chat-extras-ports.tsx', 'scripts/fixtures/member-translation-fields-ports.tsx', 'scripts/fixtures/member-translation-runtime-ports.tsx',
  ...['app/service-profile.tsx', 'lib/services/serviceTagLabel.ts', 'constants/serviceCategories.ts', 'constants/colors.ts', 'components/translation/ServiceDurationText.tsx',
    'components/translation/SyntheticServiceTranslation.tsx','components/translation/AiServiceMemberReviewTranslation.tsx','components/translation/ServiceOfferingTranslation.tsx',
    'lib/translation/syntheticServiceTranslationSource.ts','lib/translation/aiServiceMemberReviewSource.ts',
    'components/translation/MemberTranslationField.tsx', 'components/translation/MemberTranslationControls.tsx', 'contexts/MemberTranslationContext.tsx',
    'lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts', 'lib/translation/memberTranslationRuntime.ts',
    'lib/translation/memberTranslationSession.ts', 'lib/translation/memberTranslationTransport.ts'].map(f => 'rork-2026-main/expo/' + f)];
async function bundle(enabled) {
  return (await esbuild.build({ entryPoints: [path.join(root, files[0])], bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'es2022',
    loader: { '.ttf': 'dataurl' }, nodePaths: [path.join(app, 'node_modules')], resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.json'],
    alias: { react: path.join(app, 'node_modules/react'), 'react-dom': path.join(app, 'node_modules/react-dom'), '@tanstack/react-query': path.join(app, 'node_modules/@tanstack/react-query'),
      '@': app, 'react-native': path.join(app, 'node_modules/react-native-web'), 'expo-router/react-navigation': ports,
      '@/lib/api/publicationAccount': ports, '@/contexts/AppAccessContext': ports, '@/lib/supabase/client': ports, '@/lib/api/client': ports, '@/contexts/ThemeContext': ports, '@/contexts/LanguageContext': ports },
    define: { 'process.env.EXPO_PUBLIC_SUPABASE_URL': JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'), 'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY': '"synthetic-public-key-not-a-credential"',
      'process.env.NODE_ENV': '"development"', 'process.env': '{}', __DEV__: 'false' }, plugins: [{ name: 'actual-service-secondary', setup(build) {
      build.onResolve({ filter: /^b01-service-secondary$/ }, args => ({ path: args.path, namespace: 'secondary' }));
      build.onLoad({ filter: /.*/, namespace: 'secondary' }, () => ({ contents: code, loader: 'tsx', resolveDir: app }));
      build.onLoad({ filter: /MemberTranslationContext\.tsx$/ }, args => {
        let text = fs.readFileSync(args.path, 'utf8'); assert.match(text, /export const MEMBER_TRANSLATION_RUNTIME_ENABLED = false;/);
        if (enabled) text = text.replace('MEMBER_TRANSLATION_RUNTIME_ENABLED = false;', 'MEMBER_TRANSLATION_RUNTIME_ENABLED = true;');
        return { contents: text.replace('from "react-native";', `from ${JSON.stringify(ports)};`), loader: 'tsx', resolveDir: path.dirname(args.path) };
      });
    } }] })).outputFiles[0].text;
}
async function main() {
  const off = await bundle(false), on = await bundle(true), results = [], errors = [], external = []; fs.mkdirSync(output, { recursive: true });
  const fonts = { '/Rudaw-Regular.ttf': 'Rudaw-Regular.ttf', '/NotoSansArabic-Bold.ttf': 'NotoSansArabic-Bold.ttf' };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://local'); res.setHeader('Cache-Control', 'no-store');
    if (url.pathname.endsWith('.js')) { res.setHeader('Content-Type', 'text/javascript'); res.end(url.pathname === '/off.js' ? off : on); return; }
    if (fonts[url.pathname]) { res.setHeader('Content-Type', 'font/ttf'); fs.createReadStream(path.join(app, 'assets/fonts', fonts[url.pathname])).pipe(res); return; }
    res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
      @font-face{font-family:RudawRegular;src:url('/Rudaw-Regular.ttf')}@font-face{font-family:SoraniBold;src:url('/NotoSansArabic-Bold.ttf')}
      *{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}</style></head><body><div id="root"></div>
      <script src="${url.pathname === '/off' ? '/off.js' : '/on.js'}"></script></body></html>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [engine, width, locale, theme] of [['chromium', 320, 'en', 'light'], ['chromium', 320, 'ckb', 'dark'], ['chromium', 412, 'ckb', 'dark'], ['webkit', 390, 'en', 'light'], ['webkit', 390, 'ckb', 'dark']]) {
      const name = `${engine}-${width}-${locale}-${theme}`, browser = await (engine === 'webkit' ? webkit : chromium).launch({ headless: true });
      try {
        const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' }), page = await context.newPage();
        page.on('pageerror', e => errors.push({ name, message: e.message }));
        await page.route('**/*', route => { if (new URL(route.request().url()).origin === origin) return route.continue(); external.push(route.request().url()); return route.abort(); });
        const suffix = `?locale=${locale}&theme=${theme}`, record = check => results.push({ name, check, status: 'PASS' });
        const button = async (label, scope = page) => scope.getByRole('button', { name: await page.evaluate(s => window.secondaryFixture.uiText(s), label), exact: true });
        const shot = async stage => { await page.evaluate(() => document.fonts.ready);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, name + ' overflow');
          await page.screenshot({ path: path.join(output, `${name}-${stage}.png`), fullPage: true }); };
        await page.goto(origin + '/off' + suffix); await page.getByTestId('review').waitFor();
        await expect(page.getByTestId('member-translation-text')).toHaveCount(0); assert.equal(await page.evaluate(() => window.secondaryFixture.stats.reads), 0);
        await expect(page.getByTestId('duration-0')).toContainText('One hour including preparation');
        const tag = page.getByTestId('service-profile-tag-romanticcafes');
        await expect(tag).toContainText(locale === 'ckb' ? '#\u06a9\u0627\u0641\u06ce \u0695\u06c6\u0645\u0627\u0646\u0633\u06cc\u06cc\u06d5\u06a9\u0627\u0646' : '#Romantic cafes');
        await tag.click(); await page.getByTestId('service-profile-tag-unknownbrand').click();
        assert.deepEqual(await page.evaluate(() => window.secondaryFixture.searches), ['#romanticcafes', '#UnknownBrand']);
        await shot('disabled'); record('Shipping-off preserves review/duration, known tags localize and search sends raw keys without translation calls');
        await page.goto(origin + '/on' + suffix); await page.waitForFunction(() => window.secondaryFixture.runtime?.session.getScope());
        await page.evaluate(() => window.secondaryFixture.runtime.session.refresh());
        await page.evaluate(async locale => { const s = window.secondaryFixture.runtime.session;
          s.beginReview({ version: 'synthetic-v1', provider: 'cloudflare-workers-ai', locale, paragraphs: ['Synthetic test copy, not an approved privacy notice.'] }, locale);
          if (!await s.grant()) throw Error('Synthetic grant failed'); }, locale);
        await expect(await button('Translate text')).toHaveCount(3); assert.deepEqual(await page.evaluate(() => window.secondaryFixture.calls), []);
        for (let i = 0; i < 3; i++) { await (await button('Translate text')).first().click(); await expect(await button('Show original')).toHaveCount(i + 1); }
        const calls = await page.evaluate(() => window.secondaryFixture.calls);
        assert.deepEqual(calls.map(c => [c.kind, c.field]), [['service-review', 'body'], ['service-offering', 'duration_label'], ['service', 'duration_label']]);
        for (const call of calls) assert.deepEqual(Object.keys(call).sort(), ['field', 'id', 'kind', 'target']);
        await expect(page.getByTestId('review')).toContainText('Original Person'); await expect(page.getByTestId('duration-0')).toContainText('Free');
        await expect(page.getByTestId('tags')).toContainText('#UnknownBrand'); await shot('translated'); record('Only approved exact fields are translated on demand; identity/pricing/search tags stay raw');
        assert.equal(await page.locator('[role="button"] [role="button"]').count(), 0);
        for (const control of await (await button('Show original')).all()) { const box = await control.boundingBox(); assert.ok(box.height >= 44 && box.width >= 44); }
        for (const control of await page.getByTestId('tags').getByRole('button').all()) assert.ok((await control.boundingBox()).height >= 44);
        record('EN/Sorani controls fit narrow mobile layouts with independent 44/48px targets');
        for (const scope of [page.getByTestId('review'), page.getByTestId('duration-0'), page.getByTestId('duration-1')]) {
          await (await button('Show original', scope)).click(); await expect(await button('Translate text', scope)).toHaveCount(1);
        }
        const reviewView = page.getByTestId('review');
        for (const patch of [{ status: 'pending' }, { status: 'published', provenance: false }]) {
          await page.evaluate(patch => window.secondaryFixture.set(patch), patch); await expect(await button('Translate text', reviewView)).toHaveCount(0);
        }
        await page.evaluate(() => window.secondaryFixture.set({ provenance: true })); await expect(await button('Translate text', reviewView)).toHaveCount(1);
        record('Pending/local/missing-provenance reviews remain original');
        for (const mode of ['review', 'wrong-original']) {
          await page.evaluate(mode => window.secondaryFixture.mode(mode), mode); await (await button('Translate text', reviewView)).click();
          await expect(await button('Show original', reviewView)).toHaveCount(0); await expect(reviewView).toContainText('Original review');
          await expect(page.getByText('SHOULD NEVER DISPLAY')).toHaveCount(0);
          await page.evaluate(() => window.secondaryFixture.set({ visible: false })); await expect(reviewView).toHaveCount(0);
          await page.evaluate(() => window.secondaryFixture.set({ visible: true })); await expect(await button('Translate text', reviewView)).toHaveCount(1);
          record(mode + ' response cannot replace original review');
        }
        for (const change of ['source', 'access', 'background', 'account', 'provider', 'unmount']) {
          await page.evaluate(() => window.secondaryFixture.mode('hold')); await (await button('Translate text', reviewView)).click();
          await expect(await button('Cancel translation', reviewView)).toHaveCount(1);
          const before = await page.evaluate(() => window.secondaryFixture.aborts);
          await page.evaluate(change => { const f = window.secondaryFixture;
            if (change === 'source') f.set({ body: 'An edited original review for the next render.' });
            if (change === 'access') f.set({ accessible: false }); if (change === 'background') f.appState('background');
            if (change === 'account') f.set({ memberId: '00000000-0000-4000-8000-000000000099' });
            if (change === 'provider') f.set({ providerId: '00000000-0000-4000-8000-000000000099' });
            if (change === 'unmount') f.set({ visible: false });
          }, change);
          await page.waitForFunction(before => window.secondaryFixture.aborts > before, before);
          await page.evaluate(() => window.secondaryFixture.release()); await expect(await button('Show original')).toHaveCount(0);
          await page.evaluate(() => { window.secondaryFixture.set({ visible: false }); window.secondaryFixture.appState('active'); }); await expect(reviewView).toHaveCount(0);
          await page.evaluate(() => window.secondaryFixture.set({ visible: true, accessible: true, memberId: '00000000-0000-4000-8000-000000000001', providerId: '00000000-0000-4000-8000-000000000002' }));
          if (change === 'background') { await page.waitForFunction(() => window.secondaryFixture.runtime.getViewKey() !== 'unavailable'); await page.evaluate(() => window.secondaryFixture.runtime.session.refresh()); }
          await expect(await button('Translate text', reviewView)).toHaveCount(1); record(change + ' cancels the request and rejects late output');
        }
        await page.evaluate(() => window.secondaryFixture.set({ eligible: false })); await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        await shot('ineligible'); record('Ineligible/demonstration content makes no translation control available');
        await page.evaluate(() => window.secondaryFixture.unmount());
      } finally { await browser.close(); }
    }
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
    const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_SERVICE_SECONDARY_COMPONENTS_PASS', passedChecks: results.length, variants: 5, results,
      errors, externalRequests: external, activation: false, deployment: false, realMemberData: false,
      sourceFiles: files.map(file => ({ path: file, sha256: hash(path.join(root, file)) })), testSha256: hash(__filename),
      screenshots: fs.readdirSync(output).filter(f => f.endsWith('.png')).map(f => ({ path: path.relative(root, path.join(output, f)).replaceAll('\\', '/'), sha256: hash(path.join(output, f)) })),
      limits: ['Actual components/styles/i18n/runtime with synthetic identity, policy and gateway ports. Not full logged-in route, hosted or native acceptance.',
        'Shipping flags remain off; unknown tags stay original identifiers. Sample translated text is not a language-quality or provider-approval claim.'] };
    fs.writeFileSync(path.join(root, `docs/verification/b01-cloudflare-pilot-2026-10-16/local-${receiptName}-components-2026-10-18.json`), JSON.stringify(receipt, null, 2) + '\n');
    console.log(JSON.stringify({ status: receipt.status, passedChecks: results.length, screenshots: receipt.screenshots.length, errors, externalRequests: external }));
  } finally { await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
