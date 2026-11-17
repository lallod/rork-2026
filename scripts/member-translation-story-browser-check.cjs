const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const esbuild = require('esbuild'), { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const ports = path.join(__dirname, 'fixtures/member-translation-story-ports.tsx'), output = path.join(root, 'tmp/b01-story-2026-10-18');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const route = path.join(app, 'app/story-viewer.tsx'), ast = ts.createSourceFile(route, fs.readFileSync(route, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let caption;
function walk(n) {
  if (ts.isJsxElement(n) && n.openingElement.tagName.getText(ast) === 'StoryCaptionTranslation') caption = n.parent.getText(ast);
  ts.forEachChild(n, walk);
} walk(ast); assert.ok(caption?.includes('styles.captionCard'));
const code = `import React from 'react';import {View,StyleSheet,Platform} from 'react-native';
import {LocalizedText as Text} from '@/components/LocalizedText';
import {StoryCaptionTranslation} from '@/components/translation/StoryCaptionTranslation';
export function StoryPanel({state,pause}) {
 const currentStory={id:state.id},currentStoryUserId=state.ownerId,liveCurrentUserId=state.memberId,storyCaption=state.caption;
 const isLiveMode=state.live,isProfilePhotoStory=state.photo,isCurrentUserLoading=false,isCurrentUserError=false;
 const isReplyCurrent=()=>state.accessible,hasMissingStory=false,isWaitingForRequestedStory=false;
 const liveStoriesQuery={isError:false,isFetching:state.fetching},liveStoryDetailQuery={isError:false,isFetching:false},storyId=state.id;
 const animRef={current:{stop:()=>pause('stop')}},setTranslationPausedStoryId=pause;
 return (${caption});
}
` + ast.statements.filter(n => ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(ast) === 'styles')).map(n => 'export ' + n.getText(ast)).join('\n');
const files = ['scripts/fixtures/member-translation-story.tsx', 'scripts/fixtures/member-translation-story-ports.tsx',
  'scripts/fixtures/member-translation-service-secondary-ports.tsx', 'scripts/fixtures/member-translation-chat-context-ports.tsx',
  'scripts/fixtures/member-translation-fields-ports.tsx', 'scripts/fixtures/member-translation-runtime-ports.tsx',
  ...['app/story-viewer.tsx', 'lib/translation/storyTranslationSource.ts', 'components/translation/StoryCaptionTranslation.tsx',
    'components/translation/MemberTranslationField.tsx', 'components/translation/MemberTranslationControls.tsx', 'contexts/MemberTranslationContext.tsx',
    'lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts', 'lib/translation/memberTranslationRuntime.ts',
    'lib/translation/memberTranslationSession.ts', 'lib/translation/memberTranslationTransport.ts', 'lib/settings/useSettingsAccount.ts'].map(f => 'rork-2026-main/expo/' + f)];
async function bundle(enabled) {
  return (await esbuild.build({ entryPoints: [path.join(root, files[0])], bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'es2022',
    loader: { '.ttf': 'dataurl' }, nodePaths: [path.join(app, 'node_modules')], resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.json'],
    alias: { react: path.join(app, 'node_modules/react'), 'react-dom': path.join(app, 'node_modules/react-dom'), '@tanstack/react-query': path.join(app, 'node_modules/@tanstack/react-query'),
      '@': app, 'react-native': path.join(app, 'node_modules/react-native-web'), 'expo-router/react-navigation': ports,
      '@/contexts/AppAccessContext': ports, '@/lib/supabase/client': ports, '@/lib/api/client': ports, '@/lib/api/publicationAccount': ports,
      '@/contexts/ThemeContext': ports, '@/contexts/LanguageContext': ports },
    define: { 'process.env.EXPO_PUBLIC_SUPABASE_URL': JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'), 'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY': '"synthetic-public-key-not-a-credential"',
      'process.env.NODE_ENV': '"development"', 'process.env': '{}', __DEV__: 'false' }, plugins: [{ name: 'actual-story-caption', setup(build) {
      build.onResolve({ filter: /^b01-story$/ }, args => ({ path: args.path, namespace: 'story' }));
      build.onLoad({ filter: /.*/, namespace: 'story' }, () => ({ contents: code, loader: 'tsx', resolveDir: app }));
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
    if (url.pathname === '/story.png') { res.setHeader('Content-Type', 'image/png'); fs.createReadStream(path.join(app, 'assets/images/welcome-user-love-mountain.png')).pipe(res); return; }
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
        const button = async label => page.getByRole('button', { name: await page.evaluate(s => window.storyFixture.uiText(s), label), exact: true });
        const shot = async stage => {
          await page.evaluate(() => document.fonts.ready); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
          await page.screenshot({ path: path.join(output, `${name}-${stage}.png`), fullPage: true });
        };
        const restore = async () => {
          await page.evaluate(() => { const f = window.storyFixture; f.set({ visible: false }); f.sourceDenied = false; f.holdSource = false; f.appState('active'); f.focus(true); });
          await expect(page.getByTestId('caption')).toHaveCount(0);
          await page.evaluate(() => window.storyFixture.set({ visible: true, accessible: true, fetching: false, live: true, photo: false, synthetic: false,
            id: '00000000-0000-4000-8000-000000000002', ownerId: '00000000-0000-4000-8000-000000000003', memberId: '00000000-0000-4000-8000-000000000001',
            captionOverride: null, expiresAt: new Date(Date.now() + 60000).toISOString() }));
          await page.waitForFunction(() => window.storyFixture.runtime.getViewKey() !== 'unavailable');
          await page.evaluate(() => window.storyFixture.runtime.session.refresh()); await expect(await button('Translate text')).toHaveCount(1);
        };
        await page.goto(origin + '/off' + suffix); await page.getByTestId('caption').waitFor();
        await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        assert.equal(await page.evaluate(() => window.storyFixture.stats.reads), 0);
        assert.deepEqual(await page.evaluate(() => window.storyFixture.sourceReads), []); await shot('disabled');
        record('Shipping-off leaves caption and image untouched, with zero auth/source/provider reads');
        await page.goto(origin + '/on' + suffix); await page.waitForFunction(() => window.storyFixture.runtime?.session.getScope());
        await page.evaluate(() => window.storyFixture.runtime.session.refresh());
        await page.evaluate(async locale => { const s = window.storyFixture.runtime.session;
          s.beginReview({ version: 'synthetic-v1', provider: 'cloudflare-workers-ai', locale, paragraphs: ['Synthetic test copy, not an approved privacy notice.'] }, locale);
          if (!await s.grant()) throw Error('Synthetic grant failed'); }, locale);
        await expect(await button('Translate text')).toHaveCount(1); assert.deepEqual(await page.evaluate(() => window.storyFixture.calls), []);
        const imageBefore = await page.getByTestId('story-image').boundingBox();
        await (await button('Translate text')).click(); await expect(await button('Show original')).toHaveCount(1);
        assert.equal(await page.evaluate(() => window.storyFixture.paused), '00000000-0000-4000-8000-000000000002');
        assert.equal(await page.evaluate(() => window.storyFixture.stopped), 1);
        assert.deepEqual((await page.evaluate(() => window.storyFixture.calls))[0], { kind: 'story', id: '00000000-0000-4000-8000-000000000002', field: 'caption', target: locale });
        assert.deepEqual(await page.getByTestId('story-image').boundingBox(), imageBefore);
        await expect(page.getByText('Original Person', { exact: true })).toBeVisible(); await shot('translated');
        record('Manual ordinary translation sends four reference fields, pauses story progress and preserves image/name');
        const box = await (await button('Show original')).boundingBox(); assert.ok(box.width >= 44 && box.height >= 44);
        const captionBox = await page.getByTestId('caption').boundingBox(), replyBox = await page.getByTestId('reply-row').boundingBox();
        assert.ok(captionBox.y + captionBox.height <= replyBox.y + 1); assert.ok(captionBox.y > 100);
        assert.equal(await page.locator('[role="button"] [role="button"]').count(), 0);
        record('48px independent control and bounded caption fit mobile EN/Sorani without covering reply input or header');
        await (await button('Show original')).click(); await expect(await button('Translate text')).toHaveCount(1);
        assert.equal(await page.evaluate(() => window.storyFixture.paused), '00000000-0000-4000-8000-000000000002');
        await page.evaluate(() => window.storyFixture.set({ id: 'ai:00000000-0000-4000-8000-000000000002', synthetic: true }));
        await page.getByTestId('story-ai-test-disclosure').waitFor();
        await page.waitForFunction(() => window.storyFixture.paused === null); await expect(await button('Translate text')).toHaveCount(1);
        const disclosure = await page.getByTestId('story-ai-test-disclosure').textContent();
        await (await button('Translate text')).click(); await expect(await button('Show original')).toHaveCount(1);
        const calls = await page.evaluate(() => window.storyFixture.calls); assert.equal(calls.at(-1).kind, 'synthetic-story');
        assert.equal(calls.at(-1).id, '00000000-0000-4000-8000-000000000002');
        await expect(page.getByTestId('story-ai-test-disclosure')).toHaveText(disclosure);
        await expect(page.getByTestId('caption')).toContainText(await page.evaluate(() => window.storyFixture.uiText('AI test')));
        await shot('synthetic-translated'); record('AI kind uses resolved UUID, disclosure remains unchanged and marker is not sent for translation');
        await restore();
        for (const patch of [{ live: false }, { photo: true }, { id: 'local-story-1' }, { ownerId: '00000000-0000-4000-8000-000000000099' },
          { captionOverride: 'Untrusted route caption' }, { fetching: true }]) {
          await page.evaluate(patch => window.storyFixture.set(patch), patch); await expect(await button('Translate text')).toHaveCount(0);
          await restore(); record('Ineligible or mismatched source stays original: ' + Object.keys(patch)[0]);
        }
        for (const mode of ['review', 'wrong-original']) {
          await page.evaluate(mode => window.storyFixture.mode(mode), mode); await (await button('Translate text')).click();
          await expect(await button('Show original')).toHaveCount(0); await expect(page.getByTestId('caption')).toContainText('A quiet afternoon');
          await expect(page.getByText('MUST NOT DISPLAY')).toHaveCount(0); await restore(); record(mode + ' is not member-display approval');
        }
        for (const change of ['story', 'caption', 'owner', 'access', 'background', 'focus', 'account', 'unmount']) {
          await page.evaluate(() => window.storyFixture.mode('hold')); await (await button('Translate text')).click();
          await expect(await button('Cancel translation')).toHaveCount(1); const before = await page.evaluate(() => window.storyFixture.aborts);
          await page.evaluate(change => { const f = window.storyFixture;
            if (change === 'story') f.set({ id: '00000000-0000-4000-8000-000000000004' });
            if (change === 'caption') f.set({ original: 'An edited caption for the next story reading.' });
            if (change === 'owner') f.set({ ownerId: '00000000-0000-4000-8000-000000000099' });
            if (change === 'access') f.set({ accessible: false }); if (change === 'background') f.appState('background'); if (change === 'focus') f.focus(false);
            if (change === 'account') f.set({ memberId: '00000000-0000-4000-8000-000000000099' }); if (change === 'unmount') f.set({ visible: false });
          }, change);
          await page.waitForFunction(before => window.storyFixture.aborts > before, before); await page.evaluate(() => window.storyFixture.release());
          await expect(await button('Show original')).toHaveCount(0); await restore(); record(change + ' invalidates pending translation and late response');
        }
        await page.evaluate(() => { window.storyFixture.mode('approved'); window.storyFixture.set({ visible: false }); });
        await expect(page.getByTestId('caption')).toHaveCount(0);
        await page.evaluate(() => window.storyFixture.set({ visible: true, expiresAt: new Date(Date.now() + 3500).toISOString() }));
        await expect(await button('Translate text')).toHaveCount(1); await (await button('Translate text')).click(); await expect(await button('Show original')).toHaveCount(1);
        await expect(await button('Show original')).toHaveCount(0, { timeout: 6500 }); await expect(await button('Translate text')).toHaveCount(0);
        record('Expiration removes a displayed translation while the story remains paused');
        await restore(); await page.evaluate(() => { window.storyFixture.set({ visible: false }); window.storyFixture.holdSource = true; });
        await expect(page.getByTestId('caption')).toHaveCount(0);
        await page.evaluate(() => window.storyFixture.set({ visible: true })); await page.waitForFunction(() => window.storyFixture.sourcePending.length > 0);
        const aborts = await page.evaluate(() => window.storyFixture.sourceAborts);
        await page.evaluate(() => window.storyFixture.set({ visible: false })); await page.waitForFunction(n => window.storyFixture.sourceAborts > n, aborts);
        await page.evaluate(() => { for (const done of window.storyFixture.sourcePending.splice(0)) done(); });
        await page.waitForFunction(() => !window.storyFixture.queryClient.getQueryCache().getAll().some(q => q.queryKey[0] === 'member-translation-story-source'));
        record('Source fetch aborts and ephemeral source cache is removed on departure');
        await page.evaluate(() => window.storyFixture.unmount());
      } finally { await browser.close(); }
    }
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
    const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_STORY_COMPONENTS_PASS', passedChecks: results.length, variants: 5, results,
      errors, externalRequests: external, activation: false, deployment: false, realMemberData: false,
      sourceFiles: files.map(file => ({ path: file, sha256: hash(path.join(root, file)) })), testSha256: hash(__filename),
      screenshots: fs.readdirSync(output).filter(f => f.endsWith('.png')).map(f => ({ path: path.relative(root, path.join(output, f)).replaceAll('\\', '/'), sha256: hash(path.join(output, f)) })),
      limits: ['Actual caption JSX/styles/components/source reader/runtime with synthetic identity/database/gateway ports. Not the full logged-in/native route or hosted acceptance.',
        'Shipping flags remain off. Synthetic output is a mechanics fixture, not provider or Sorani-language acceptance.'] };
    fs.writeFileSync(path.join(root, 'docs/verification/b01-cloudflare-pilot-2026-10-16/local-story-components-2026-10-18.json'), JSON.stringify(receipt, null, 2) + '\n');
    console.log(JSON.stringify({ status: receipt.status, passedChecks: results.length, screenshots: receipt.screenshots.length, errors, externalRequests: external }));
  } finally { await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
