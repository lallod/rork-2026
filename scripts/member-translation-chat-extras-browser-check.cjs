const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const esbuild = require('esbuild');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const sharedAi = process.argv.includes('--shared-ai'), sharedAiRegression = process.argv.includes('--shared-ai-regression');
const eventRegression = process.argv.includes('--synthetic-events-regression');
const receiptName = process.argv.includes('--synthetic-services-regression') ? 'synthetic-services-chat-regression' : eventRegression ? (sharedAi ? 'synthetic-events-ai-post-regression' : 'synthetic-events-chat-regression') : sharedAi ? 'shared-ai-posts' : sharedAiRegression ? 'shared-ai-posts-chat-regression' : 'chat-extras';
const ports = path.join(__dirname, 'fixtures/member-translation-chat-extras-ports.tsx'), output = path.join(root, `tmp/b01-${receiptName}-2026-10-18`);
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function declarations(file, names) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  return source.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text)
    || ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(source) === 'styles')).map(node => 'export ' + node.getText(source)).join('\n');
}
const common = `import React from 'react';import {View,StyleSheet,Platform} from 'react-native';
import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
import {useTheme,useLanguage} from ${JSON.stringify(ports)};
import {MemberTranslationField} from '@/components/translation/MemberTranslationField';
import {ServiceOfferingTranslation} from '@/components/translation/ServiceOfferingTranslation';
import {SharedMemberTranslation} from '@/components/translation/SharedMemberTranslation';
import {attachmentSystemLabel} from '@/lib/messages/attachmentLabel';
import LocalEventCoverPreview from ${JSON.stringify(ports)};
import {ImagePlus,Mic,ChevronRight} from 'lucide-react-native';`;
const chatSource = common + 'const USE_NATIVE_DRIVER=false;\n' + declarations(path.join(app, 'app/(tabs)/messages/chat.tsx'), ['ChatSharedPreview', 'ChatAttachment']);
const serviceSource = common + declarations(path.join(app, 'app/service-profile.tsx'), ['ServiceRequestChoice', 'normalizeServiceTagId']);
const sources = ['scripts/fixtures/member-translation-chat-extras.tsx', 'scripts/fixtures/member-translation-chat-extras-ports.tsx',
  'rork-2026-main/expo/components/translation/ServiceOfferingTranslation.tsx','rork-2026-main/expo/components/translation/SyntheticServiceTranslation.tsx',
  'rork-2026-main/expo/lib/translation/syntheticServiceTranslationSource.ts',
  'rork-2026-main/expo/components/translation/SyntheticEventTranslation.tsx','rork-2026-main/expo/lib/translation/syntheticEventTranslationSource.ts',
  'scripts/fixtures/member-translation-lists-ports.tsx', 'scripts/fixtures/member-translation-previews-ports.tsx', 'scripts/fixtures/member-translation-fields-ports.tsx',
  'scripts/fixtures/member-translation-runtime-ports.tsx', 'rork-2026-main/expo/app/service-profile.tsx', 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx',
  'rork-2026-main/expo/components/translation/SharedMemberTranslation.tsx', 'rork-2026-main/expo/lib/translation/sharedTranslationSource.ts',
  'rork-2026-main/expo/components/translation/SharedSyntheticPostTranslation.tsx', 'rork-2026-main/expo/lib/translation/sharedSyntheticPostSource.ts',
  'rork-2026-main/expo/lib/translation/syntheticPostTranslationSource.ts', 'scripts/member-translation-shared-ai-posts-browser-cases.cjs',
  'rork-2026-main/expo/lib/messages/attachmentLabel.ts', 'rork-2026-main/expo/components/translation/MemberTranslationField.tsx',
  'rork-2026-main/expo/components/translation/MemberTranslationControls.tsx', 'rork-2026-main/expo/contexts/MemberTranslationContext.tsx',
  'rork-2026-main/expo/lib/translation/memberTranslationField.ts', 'rork-2026-main/expo/lib/translation/memberTranslationRuntime.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationSession.ts', 'rork-2026-main/expo/lib/translation/memberTranslationText.ts',
  'rork-2026-main/expo/lib/translation/memberTranslationTransport.ts'];
async function bundle(enabled) {
  return (await esbuild.build({ entryPoints: [path.join(root, sources[0])], bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'es2022',
    loader: { '.ttf': 'dataurl' }, nodePaths: [path.join(app, 'node_modules')], resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.json'],
    alias: { react: path.join(app, 'node_modules/react'), 'react-dom': path.join(app, 'node_modules/react-dom'), '@tanstack/react-query': path.join(app, 'node_modules/@tanstack/react-query'),
      '@': app, 'react-native': path.join(app, 'node_modules/react-native-web'), 'expo-router/react-navigation': ports,
      '@/contexts/AppAccessContext': ports, '@/lib/supabase/client': ports, '@/lib/api/client': ports, '@/contexts/ThemeContext': ports,
      '@/contexts/LanguageContext': ports, '@/lib/api/publicationAccount': ports },
    define: { 'process.env.EXPO_PUBLIC_SUPABASE_URL': JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'), 'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY': JSON.stringify('synthetic-public-key-not-a-credential'),
      'process.env.NODE_ENV': '"development"', 'process.env': '{}', __DEV__: 'false' }, plugins: [{ name: 'actual-chat-extras', setup(build) {
      build.onResolve({ filter: /^b01-(service-choices|chat-extras)$/ }, args => ({ path: args.path, namespace: 'extras' }));
      build.onLoad({ filter: /.*/, namespace: 'extras' }, args => ({ contents: args.path === 'b01-chat-extras' ? chatSource : serviceSource, loader: 'tsx', resolveDir: app }));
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
        if (sharedAi) {
          await require('./member-translation-shared-ai-posts-browser-cases.cjs')({ page, origin, suffix: suffix + '&shared-ai=1', uid, locale, label, button, record, capture, expect });
          continue;
        }
        const shared = page.getByTestId('shared-post'), choice = page.getByTestId('choice-0'), photo = page.getByTestId('attachment-' + uid(16));
        await page.goto(origin + '/off' + suffix); await photo.waitFor(); await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        assert.deepEqual(await page.evaluate(() => window.extrasFixture.sourceReads), []); assert.equal(await page.evaluate(() => window.extrasFixture.stats.reads), 0);
        await expect(page.getByTestId('attachment-' + uid(18))).toContainText(await label('Shared an image'));
        await expect(page.getByTestId('attachment-' + uid(19))).toContainText((await label('Voice message')) + ' - 1:05');
        const originalPhotoBox = await photo.getByTestId('preview-media').boundingBox();
        await capture('disabled'); record('Disabled shipping path makes no translation/source/auth requests; canonical attachment labels localize without altering duration');
        await page.goto(origin + '/on' + suffix); await page.waitForFunction(() => window.extrasFixture.runtime?.session.getScope());
        await page.evaluate(() => window.extrasFixture.runtime.session.refresh());
        await page.evaluate(async locale => { const session = window.extrasFixture.runtime.session; session.beginReview({ version: 'synthetic-v1', provider: 'cloudflare-workers-ai', locale,
          paragraphs: ['Synthetic test copy, not an approved privacy notice.'] }, locale); if (!await session.grant()) throw Error('Synthetic grant failed'); }, locale);
        await expect(await button('Translate text')).toHaveCount(6); assert.deepEqual(await page.evaluate(() => window.extrasFixture.calls), []);
        assert.ok((await page.evaluate(() => window.extrasFixture.sourceReads)).every(row => ['posts', 'events'].includes(row.table)));
        record('Six manual fields become available only in the test bundle; only real post/event source tables are read and no automatic translation occurs');
        for (const id of ['choice-0', 'choice-1', 'shared-post', 'shared-event', 'attachment-' + uid(16), 'attachment-' + uid(17)]) {
          await (await button('Translate text', page.getByTestId(id))).click(); await expect(await button('Show original', page.getByTestId(id))).toHaveCount(1);
        }
        const calls = await page.evaluate(() => window.extrasFixture.calls); assert.equal(calls.length, 6);
        assert.deepEqual(calls.map(c => [c.kind, c.field]), [['service-offering', 'name'], ['service', 'title'], ['post', 'body'], ['event', 'title'], ['message', 'body'], ['message', 'body']]);
        for (const call of calls) assert.deepEqual(Object.keys(call).sort(), ['field', 'id', 'kind', 'target']);
        assert.equal(calls[0].id, uid(10)); assert.equal(calls[1].id, uid(11));
        await expect(page.getByTestId('shared-service')).toContainText('Original Business'); await expect(page.getByTestId('shared-profile')).toContainText('Original Person');
        await capture('translated'); record('Six exact field references translate; complete post source is bound separately from its shortened preview; business/person names remain original');
        assert.equal(await page.locator('[role="button"] [role="button"], [role="radio"] [role="button"]').count(), 0);
        for (const control of await (await button('Show original')).all()) { const box = await control.boundingBox(); assert.ok(box.width >= 47 && box.height >= 47); }
        for (const radio of await page.getByRole('radio').all()) { const box = await radio.boundingBox(); assert.ok(box.height >= 44); }
        assert.ok(await photo.locator('img').first().evaluate(img => img.complete && img.naturalWidth > 0));
        const translatedPhotoBox = await photo.getByTestId('preview-media').boundingBox();
        assert.equal(translatedPhotoBox.width, originalPhotoBox.width); assert.equal(translatedPhotoBox.height, originalPhotoBox.height);
        record('EN/Sorani narrow layouts retain 44/48px independent controls, loaded media and no nested actions');
        await choice.getByRole('radio').click(); assert.deepEqual(await page.evaluate(() => window.extrasFixture.selected), ['Original offering for family celebrations']);
        await expect(choice.getByRole('radio')).toHaveAttribute('aria-checked', 'true');
        await shared.getByTestId('chat-message-shared-post-' + uid(20)).click();
        await page.getByTestId('chat-voice-message-' + uid(17)).click();
        assert.deepEqual(await page.evaluate(() => window.extrasFixture.navigation), [uid(12), 'https://example.invalid/voice']);
        record('Translated service selection keeps the original value; shared navigation and voice playback receive original IDs/URLs');
        while (await (await button('Show original')).count()) await (await button('Show original')).first().click();
        await expect(shared).toContainText('Complete shared post'); await expect(photo).toContainText('Original caption attached to a photograph.');
        await page.evaluate(() => window.extrasFixture.set({ isMe: true, disabled: true })); await expect(choice.getByRole('radio')).toBeDisabled();
        await capture('own-disabled'); await page.evaluate(() => window.extrasFixture.set({ isMe: false, disabled: false }));
        record('Original and sent-message colors remain readable; disabling booking actions does not change source values');
        for (const change of ['source-text', 'scope', 'access', 'focus', 'background', 'removed']) {
          await page.evaluate(() => window.extrasFixture.mode('hold')); await (await button('Translate text', photo)).click(); await expect(await button('Cancel translation', photo)).toHaveCount(1);
          const before = await page.evaluate(() => window.extrasFixture.aborts);
          await page.evaluate(change => { const f = window.extrasFixture; if (change === 'source-text') f.set({ caption: 'Changed attachment caption' });
            if (change === 'scope') f.set({ scope: 'next' }); if (change === 'access') f.set({ accessible: false }); if (change === 'focus') f.focus(false);
            if (change === 'background') f.appState('background'); if (change === 'removed') f.set({ visible: false }); }, change);
          await page.waitForFunction(before => window.extrasFixture.aborts > before, before); await page.evaluate(() => window.extrasFixture.release());
          await expect(await button('Show original')).toHaveCount(0);
          await page.evaluate(() => { const f = window.extrasFixture; f.set({ visible: false }); }); await expect(photo).toHaveCount(0);
          await page.evaluate(() => { const f = window.extrasFixture; f.focus(true); f.appState('active'); f.mode('approved'); f.set({ visible: true, accessible: true }); });
          if (change === 'background') { await page.waitForFunction(() => window.extrasFixture.runtime.getViewKey() !== 'unavailable'); await page.evaluate(() => window.extrasFixture.runtime.session.refresh()); }
          await expect(await button('Translate text', photo)).toHaveCount(1); record(change + ' cancels attachment translation and rejects its late reply');
        }
        await page.evaluate(() => window.extrasFixture.set({ stale: true })); await expect(await button('Translate text', shared)).toHaveCount(0); await expect(shared).toContainText('A stale title');
        await page.evaluate(() => window.extrasFixture.set({ stale: false, ownerAllowed: false })); await expect(await button('Translate text', shared)).toHaveCount(0);
        await page.evaluate(() => window.extrasFixture.set({ ownerAllowed: true })); await expect(await button('Translate text', shared)).toHaveCount(1);
        record('Stale preview mismatches and blocked source owners cannot translate, even with a readable cached field');
        await page.evaluate(() => window.extrasFixture.mode('hold')); await (await button('Translate text', shared)).click(); const before = await page.evaluate(() => window.extrasFixture.aborts);
        await page.evaluate(() => window.extrasFixture.set({ ownerAllowed: false })); await page.waitForFunction(before => window.extrasFixture.aborts > before, before);
        await page.evaluate(() => { window.extrasFixture.release(); window.extrasFixture.mode('approved'); window.extrasFixture.set({ ownerAllowed: true }); });
        await expect(await button('Show original', shared)).toHaveCount(0); record('Owner visibility loss aborts an in-flight share translation');
        await page.evaluate(() => { const f = window.extrasFixture; f.set({ visible: false }); f.holdSource = true; }); await expect(shared).toHaveCount(0);
        await page.evaluate(() => window.extrasFixture.set({ visible: true })); await page.waitForFunction(() => window.extrasFixture.sourcePending.length > 0);
        const sourceBefore = await page.evaluate(() => window.extrasFixture.sourceAborts); await page.evaluate(() => window.extrasFixture.set({ accessible: false }));
        await page.waitForFunction(before => window.extrasFixture.sourceAborts > before, sourceBefore);
        await page.evaluate(() => { const f = window.extrasFixture; f.holdSource = false; f.releaseSources(); });
        await expect(await button('Translate text', shared)).toHaveCount(0); await page.evaluate(() => window.extrasFixture.set({ accessible: true }));
        await expect(await button('Translate text', shared)).toHaveCount(1); record('Losing conversation access aborts the additional member-scoped source read');
        await page.evaluate(() => { const f = window.extrasFixture; f.sourceDenied = true; f.set({ visible: false }); }); await expect(shared).toHaveCount(0);
        await page.waitForFunction(() => window.extrasFixture.sourceCacheCount() === 0);
        await page.evaluate(() => window.extrasFixture.set({ visible: true })); await shared.waitFor();
        await expect(await button('Translate text', shared)).toHaveCount(0); await expect(shared).toContainText('Complete shared post');
        await page.evaluate(() => { const f = window.extrasFixture; f.sourceDenied = false; f.set({ visible: false }); }); await expect(shared).toHaveCount(0);
        await page.evaluate(() => window.extrasFixture.set({ visible: true })); await expect(await button('Translate text', shared)).toHaveCount(1);
        record('Missing/denied shared content stays original; unmounted source records are removed from the ephemeral cache');
        await page.evaluate(() => window.extrasFixture.mode('review')); await (await button('Translate text', choice)).click();
        await expect(choice).toContainText(await label('Translation unavailable. Original text is shown.')); await capture('review-rejected');
        record('Review-only provider output stays hidden and preserves the original choice');
        await page.evaluate(providerId => window.extrasFixture.set({ providerId }), uid(99)); await expect(await button('Translate text', page.getByTestId('choice-1'))).toHaveCount(0);
        for (const patch of [{ synthetic: true }, { synthetic: false, live: false }, { live: true, memberId: uid(99) }]) {
          await page.evaluate(patch => window.extrasFixture.set(patch), patch); await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        }
        record('Wrong provider parent, local/synthetic content and a different account fail closed');
        await page.evaluate(() => window.extrasFixture.unmount());
      } finally { await browser.close(); }
    }
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
    const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: sharedAi ? 'LOCAL_SHARED_AI_POST_COMPONENTS_PASS' : sharedAiRegression ? 'LOCAL_SHARED_AI_CHAT_REGRESSION_COMPONENTS_PASS' : 'LOCAL_CHAT_EXTRAS_COMPONENTS_PASS', passedChecks: results.length, variants: 5, results,
      errors, externalRequests: external, activation: false, deployment: false, realMemberData: false,
      screenshots: fs.readdirSync(output).filter(file => file.endsWith('.png')).map(file => ({ path: path.relative(root, path.join(output, file)).replaceAll('\\', '/'), sha256: hash(path.join(output, file)) })),
      sourceFiles: sources.map(file => ({ path: file, sha256: hash(path.join(root, file)) })), testSha256: hash(__filename),
      limits: ['Actual request-choice and chat components/styles, shared-source loader and translation runtime; synthetic member database, consent, responses and action callbacks.',
        'Not full logged-in routes, hosted RLS/provider acceptance or native physical device acceptance. Both shipping switches remain off.'] };
    fs.writeFileSync(path.join(root, `docs/verification/b01-cloudflare-pilot-2026-10-16/local-${receiptName}-components-2026-10-18.json`), JSON.stringify(receipt, null, 2) + '\n');
    console.log(JSON.stringify({ status: receipt.status, passedChecks: receipt.passedChecks, variants: receipt.variants, screenshots: receipt.screenshots.length, errors, external }));
  } finally { await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
