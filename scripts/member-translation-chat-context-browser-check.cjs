const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const esbuild = require('esbuild'), { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const ports = path.join(__dirname, 'fixtures/member-translation-chat-context-ports.tsx'), output = path.join(root, 'tmp/b01-service-duration-context-2026-10-18');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const routeFile = path.join(app, 'app/(tabs)/messages/chat.tsx');
const ast = ts.createSourceFile(routeFile, fs.readFileSync(routeFile, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['ServiceConversationIntro', 'SharedContextBanner', 'serviceConversationPrompt', 'sharedPostBannerLabel', 'formatServiceIntroRating', 'normalizeTestIdValue'];
const code = `import React from 'react';import {View,StyleSheet,Platform} from 'react-native';
import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
import {useTheme,useLanguage} from ${JSON.stringify(ports)};
import {MemberTranslationField} from '@/components/translation/MemberTranslationField';
import {ServiceDurationText} from '@/components/translation/ServiceDurationText';
import {SharedMemberTranslation} from '@/components/translation/SharedMemberTranslation';
import LocalEventCoverPreview from ${JSON.stringify(ports)};
import Avatar from ${JSON.stringify(ports)};
import {ChevronRight,BadgeCheck,MapPin,Star,Send} from 'lucide-react-native';const USE_NATIVE_DRIVER=false;\n` + ast.statements.filter(node =>
  ts.isFunctionDeclaration(node) && names.includes(node.name?.text) || ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(ast) === 'styles'))
  .map(node => 'export ' + node.getText(ast)).join('\n');
const sources = ['scripts/fixtures/member-translation-chat-context.tsx', 'scripts/fixtures/member-translation-chat-context-ports.tsx', 'scripts/fixtures/member-translation-chat-extras-ports.tsx',
  'scripts/fixtures/member-translation-lists-ports.tsx', 'scripts/fixtures/member-translation-previews-ports.tsx', 'scripts/fixtures/member-translation-fields-ports.tsx',
  'scripts/fixtures/member-translation-runtime-ports.tsx', 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx',
  'rork-2026-main/expo/components/translation/SharedMemberTranslation.tsx', 'rork-2026-main/expo/lib/translation/sharedTranslationSource.ts',
  'rork-2026-main/expo/components/translation/MemberTranslationField.tsx', 'rork-2026-main/expo/components/translation/ServiceDurationText.tsx', 'rork-2026-main/expo/components/translation/MemberTranslationControls.tsx',
  'rork-2026-main/expo/contexts/MemberTranslationContext.tsx', 'rork-2026-main/expo/lib/translation/memberTranslationField.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationRuntime.ts', 'rork-2026-main/expo/lib/translation/memberTranslationSession.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationText.ts', 'rork-2026-main/expo/lib/translation/memberTranslationTransport.ts'];
async function bundle(enabled) {
  return (await esbuild.build({ entryPoints: [path.join(root, sources[0])], bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'es2022',
    loader: { '.ttf': 'dataurl' }, nodePaths: [path.join(app, 'node_modules')], resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.json'],
    alias: { react: path.join(app, 'node_modules/react'), 'react-dom': path.join(app, 'node_modules/react-dom'), '@tanstack/react-query': path.join(app, 'node_modules/@tanstack/react-query'),
      '@': app, 'react-native': path.join(app, 'node_modules/react-native-web'), 'expo-router/react-navigation': ports,
      '@/contexts/AppAccessContext': ports, '@/lib/supabase/client': ports, '@/lib/api/client': ports, '@/contexts/ThemeContext': ports,
      '@/contexts/LanguageContext': ports, '@/lib/api/publicationAccount': ports },
    define: { 'process.env.EXPO_PUBLIC_SUPABASE_URL': JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'), 'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY': '"synthetic-public-key-not-a-credential"',
      'process.env.NODE_ENV': '"development"', 'process.env': '{}', __DEV__: 'false' }, plugins: [{ name: 'actual-chat-context', setup(build) {
      build.onResolve({ filter: /^b01-chat-context$/ }, args => ({ path: args.path, namespace: 'context' }));
      build.onLoad({ filter: /.*/, namespace: 'context' }, () => ({ contents: code, loader: 'tsx', resolveDir: app }));
      build.onLoad({ filter: /MemberTranslationContext\.tsx$/ }, args => {
        let source = fs.readFileSync(args.path, 'utf8'); assert.match(source, /export const MEMBER_TRANSLATION_RUNTIME_ENABLED = false;/);
        if (enabled) source = source.replace('MEMBER_TRANSLATION_RUNTIME_ENABLED = false;', 'MEMBER_TRANSLATION_RUNTIME_ENABLED = true;');
        return { contents: source.replace('from "react-native";', `from ${JSON.stringify(ports)};`), loader: 'tsx', resolveDir: path.dirname(args.path) };
      });
    } }] })).outputFiles[0].text;
}
async function main() {
  const off = await bundle(false), on = await bundle(true), results = [], errors = [], external = []; fs.mkdirSync(output, { recursive: true });
  const assets = { '/Rudaw-Regular.ttf': ['font/ttf', 'assets/fonts/Rudaw-Regular.ttf'], '/NotoSansArabic-Bold.ttf': ['font/ttf', 'assets/fonts/NotoSansArabic-Bold.ttf'],
    '/photo.png': ['image/png', 'assets/images/welcome-user-love-mountain.png'] };
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://local').pathname; res.setHeader('Cache-Control', 'no-store');
    if (pathname === '/off.js' || pathname === '/on.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(pathname === '/off.js' ? off : on); return; }
    if (assets[pathname]) { res.setHeader('Content-Type', assets[pathname][0]); fs.createReadStream(path.join(app, assets[pathname][1])).pipe(res); return; }
    res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
    @font-face{font-family:RudawRegular;src:url('/Rudaw-Regular.ttf')}@font-face{font-family:SoraniBold;src:url('/NotoSansArabic-Bold.ttf')}
    *{box-sizing:border-box}body{margin:0;background:${req.url.includes('theme=dark') ? '#0f1813' : '#f5f7f5'};font-family:Arial,sans-serif}</style></head>
    <body><div id="root"></div><script src="${pathname === '/off' ? '/off.js' : '/on.js'}"></script></body></html>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [engine, width, locale, theme] of [['chromium', 320, 'en', 'light'], ['chromium', 320, 'ckb', 'dark'], ['chromium', 412, 'ckb', 'dark'], ['webkit', 390, 'en', 'light'], ['webkit', 390, 'ckb', 'dark']]) {
      const name = `${engine}-${width}-${locale}-${theme}`, browser = await (engine === 'webkit' ? webkit : chromium).launch({ headless: true });
      try {
        const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' }), page = await context.newPage();
        page.on('pageerror', error => errors.push({ name, message: error.message }));
        await page.route('**/*', route => { if (new URL(route.request().url()).origin === origin) return route.continue(); external.push(route.request().url()); return route.abort(); });
        const suffix = `?locale=${locale}&theme=${theme}`, uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
        const label = text => page.evaluate(text => window.extrasFixture.uiText(text), text);
        const button = async (text, scope = page) => scope.getByRole('button', { name: await label(text), exact: true });
        const record = check => results.push({ name, check, status: 'PASS' });
        const capture = async stage => { await page.evaluate(() => document.fonts.ready); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, name + ' overflow ' + stage);
          await page.screenshot({ path: path.join(output, `${name}-${stage}.png`), fullPage: true }); };
        const intro = page.getByTestId('chat-service-intro'), event = page.getByTestId('unsent-event'), post = page.getByTestId('unsent-post');
        await page.goto(origin + '/off' + suffix); await intro.waitFor(); await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        assert.deepEqual(await page.evaluate(() => window.extrasFixture.sourceReads), []); assert.equal(await page.evaluate(() => window.extrasFixture.stats.reads), 0);
        await expect(post).toContainText('Flexible'); if (locale === 'ckb') await expect(post).not.toContainText("'s post");
        await expect(intro).toContainText('Free'); await expect(intro).toContainText('Daily');
        const imageBefore = await event.getByTestId('preview-media').boundingBox();
        await capture('disabled'); record('Shipping-off path makes no translation/source/auth calls; post attribution localizes without translating its name');
        await page.goto(origin + '/on' + suffix); await page.waitForFunction(() => window.extrasFixture.runtime?.session.getScope());
        await page.evaluate(() => window.extrasFixture.runtime.session.refresh());
        await page.evaluate(async locale => { const s = window.extrasFixture.runtime.session; s.beginReview({ version: 'synthetic-v1', provider: 'cloudflare-workers-ai', locale,
          paragraphs: ['Synthetic test copy, not an approved privacy notice.'] }, locale); if (!await s.grant()) throw Error('Synthetic grant failed'); }, locale);
        await expect(await button('Translate text')).toHaveCount(5); assert.deepEqual(await page.evaluate(() => window.extrasFixture.calls), []);
        assert.ok((await page.evaluate(() => window.extrasFixture.sourceReads)).every(row => row.table === 'events'));
        record('Only service names, durations and the exact unsent event field are available; no automatic provider request or person/business translation');
        for (let i = 0; i < 4; i++) { await (await button('Translate text', intro)).first().click(); await expect(await button('Show original', intro)).toHaveCount(i + 1); }
        await (await button('Translate text', event)).click(); await expect(await button('Show original', event)).toHaveCount(1);
        const calls = await page.evaluate(() => window.extrasFixture.calls); assert.deepEqual(calls.map(c => [c.kind, c.field]), [['service-offering', 'name'], ['service-offering', 'duration_label'], ['service', 'title'], ['service', 'duration_label'], ['event', 'title']]);
        for (const call of calls) assert.deepEqual(Object.keys(call).sort(), ['field', 'id', 'kind', 'target']);
        await expect(intro).toContainText('Free'); await expect(intro).toContainText('Original Business');
        await capture('translated'); record('Reference-only requests bind exact originals, including duration; price/business name and post attribution remain original');
        assert.equal(await page.locator('[role="button"] [role="button"]').count(), 0);
        for (const control of await (await button('Show original')).all()) { const box = await control.boundingBox(); assert.ok(box.width >= 47 && box.height >= 47); }
        for (const id of ['chat-service-intro-service-flexible', 'chat-service-intro-ask', 'chat-service-intro-view-profile']) assert.ok((await page.getByTestId(id).boundingBox()).height >= 44);
        assert.ok(await event.locator('img').first().evaluate(img => img.complete && img.naturalWidth > 0));
        const imageAfter = await event.getByTestId('preview-media').boundingBox(); assert.equal(imageBefore.width, imageAfter.width); assert.equal(imageBefore.height, imageAfter.height);
        record('Narrow EN/Sorani layouts preserve 44/48px non-nested actions, visible media and stable thumbnail size');
        await page.getByTestId('chat-service-intro-service-flexible').click(); await page.getByTestId('chat-service-intro-ask').click();
        const prompts = await page.evaluate(() => window.extrasFixture.prompts); assert.equal(prompts.length, 2); assert.equal(prompts[0], prompts[1]);
        assert.ok(prompts[0].includes('Flexible (Free)')); assert.ok(prompts[0].includes('Original Business'));
        assert.ok(!prompts[0].includes('Synthetic translated')); if (locale === 'ckb') assert.ok(!prompts[0].startsWith('Hi '));
        await page.getByTestId('chat-shared-event-open').click(); await page.getByTestId('chat-service-intro-view-profile').click();
        assert.deepEqual(await page.evaluate(() => window.extrasFixture.navigation), [uid(12), uid(2)]);
        record('Translated choices still create original-valued localized prompts; event/provider navigation keeps original IDs');
        while (await (await button('Show original')).count()) await (await button('Show original')).first().click();
        await page.evaluate(() => window.extrasFixture.set({ disabled: true })); await expect(page.getByTestId('chat-service-intro-ask')).toBeDisabled();
        await expect(page.getByTestId('chat-service-intro-service-flexible')).toBeDisabled(); await capture('disabled-prompts');
        await page.evaluate(() => window.extrasFixture.set({ disabled: false })); record('Existing prompt disablement remains effective independently of read-only translation');
        for (const change of ['source', 'scope', 'access', 'focus', 'background', 'removed']) {
          await page.evaluate(() => window.extrasFixture.mode('hold')); await (await button('Translate text', intro)).first().click(); await expect(await button('Cancel translation', intro)).toHaveCount(1);
          const before = await page.evaluate(() => window.extrasFixture.aborts);
          await page.evaluate(change => { const f = window.extrasFixture; if (change === 'source') f.set({ serviceName: 'Updated offering name' }); if (change === 'scope') f.set({ scope: 'next' });
            if (change === 'access') f.set({ accessible: false }); if (change === 'focus') f.focus(false); if (change === 'background') f.appState('background'); if (change === 'removed') f.set({ visible: false }); }, change);
          await page.waitForFunction(before => window.extrasFixture.aborts > before, before); await page.evaluate(() => window.extrasFixture.release());
          await expect(await button('Show original')).toHaveCount(0);
          await page.evaluate(() => window.extrasFixture.set({ visible: false })); await expect(intro).toHaveCount(0);
          await page.evaluate(() => { const f = window.extrasFixture; f.focus(true); f.appState('active'); f.mode('approved'); f.set({ visible: true, accessible: true, serviceName: 'Flexible' }); });
          if (change === 'background') { await page.waitForFunction(() => window.extrasFixture.runtime.getViewKey() !== 'unavailable'); await page.evaluate(() => window.extrasFixture.runtime.session.refresh()); }
          await expect(await button('Translate text', intro)).toHaveCount(4); record(change + ' aborts service-intro translation and rejects late replies');
        }
        await page.evaluate(() => window.extrasFixture.set({ stale: true })); await expect(await button('Translate text', event)).toHaveCount(0);
        await page.evaluate(() => window.extrasFixture.set({ stale: false, ownerAllowed: false })); await expect(await button('Translate text', event)).toHaveCount(0);
        await page.evaluate(() => window.extrasFixture.set({ ownerAllowed: true })); await expect(await button('Translate text', event)).toHaveCount(1);
        record('Unsent event never accepts a 300-character truncated title or a hidden/blocked organizer');
        for (const change of ['consumed', 'owner', 'recipient']) {
          await page.evaluate(() => window.extrasFixture.mode('hold')); await (await button('Translate text', event)).click(); await expect(await button('Cancel translation', event)).toHaveCount(1);
          const before = await page.evaluate(() => window.extrasFixture.aborts);
          await page.evaluate(change => { const f = window.extrasFixture; if (change === 'consumed') f.set({ consumed: true }); if (change === 'owner') f.set({ ownerAllowed: false }); if (change === 'recipient') f.set({ scope: 'another-recipient' }); }, change);
          await page.waitForFunction(before => window.extrasFixture.aborts > before, before);
          await page.evaluate(() => { const f = window.extrasFixture; f.release(); f.mode('approved'); f.set({ consumed: false, ownerAllowed: true }); });
          await expect(await button('Show original', event)).toHaveCount(0); await expect(await button('Translate text', event)).toHaveCount(1);
          record(change + ' invalidates unsent event translation without changing shared data');
        }
        await page.evaluate(() => { const f = window.extrasFixture; f.set({ visible: false }); f.holdSource = true; }); await expect(event).toHaveCount(0);
        await page.evaluate(() => window.extrasFixture.set({ visible: true })); await page.waitForFunction(() => window.extrasFixture.sourcePending.length > 0);
        const sourceBefore = await page.evaluate(() => window.extrasFixture.sourceAborts); await page.evaluate(() => window.extrasFixture.set({ accessible: false }));
        await page.waitForFunction(before => window.extrasFixture.sourceAborts > before, sourceBefore);
        await page.evaluate(() => { const f = window.extrasFixture; f.holdSource = false; f.releaseSources(); }); await expect(await button('Translate text', event)).toHaveCount(0);
        await page.waitForFunction(() => window.extrasFixture.sourceCacheCount() === 0);
        await page.evaluate(() => window.extrasFixture.set({ accessible: true })); await expect(await button('Translate text', event)).toHaveCount(1);
        record('Losing conversation access cancels the exact-source read and removes its transient cache');
        await page.evaluate(() => window.extrasFixture.mode('review')); await (await button('Translate text', event)).click();
        await expect(event).toContainText(await label('Translation unavailable. Original text is shown.')); await capture('review-rejected'); record('Unapproved provider output is never displayed');
        await page.evaluate(providerId => window.extrasFixture.set({ providerId }), uid(99)); await expect(await button('Translate text', intro)).toHaveCount(0);
        for (const patch of [{ synthetic: true }, { synthetic: false, live: false }, { live: true, memberId: uid(99) }]) {
          await page.evaluate(patch => window.extrasFixture.set(patch), patch); await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        }
        record('Wrong provider, local/synthetic mode and changed member fail closed'); await page.evaluate(() => window.extrasFixture.unmount());
      } finally { await browser.close(); }
    }
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
    const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_CHAT_CONTEXT_COMPONENTS_PASS', passedChecks: results.length, variants: 5, results,
      errors, externalRequests: external, activation: false, deployment: false, realMemberData: false,
      screenshots: fs.readdirSync(output).filter(file => file.endsWith('.png')).map(file => ({ path: path.relative(root, path.join(output, file)).replaceAll('\\', '/'), sha256: hash(path.join(output, file)) })),
      sourceFiles: sources.map(file => ({ path: file, sha256: hash(path.join(root, file)) })), testSha256: hash(__filename),
      limits: ['Actual chat-intro/banner components, styles, source loader and translation runtime with synthetic identity/consent/database/provider ports.',
        'Not full logged-in routes, hosted RLS, provider approval or native physical-device acceptance; shipping switches remain off.'] };
    fs.writeFileSync(path.join(root, 'docs/verification/b01-cloudflare-pilot-2026-10-16/local-service-duration-context-components-2026-10-18.json'), JSON.stringify(receipt, null, 2) + '\n');
    console.log(JSON.stringify({ status: receipt.status, passedChecks: results.length, screenshots: receipt.screenshots.length, errors, externalRequests: external }));
  } finally { await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
