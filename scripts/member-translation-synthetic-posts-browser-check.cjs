const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const esbuild = require('esbuild'), { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const memberComments = process.argv.includes('--member-comments');
const scope = memberComments ? 'ai-member-comments' : process.argv.includes('--member-comments-regression') ? 'ai-member-comments-generated-regression' : 'synthetic-posts';
const ports = path.join(__dirname, 'fixtures/member-translation-synthetic-posts-ports.tsx'), output = path.join(root, `tmp/b01-${scope}-2026-10-18`);
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function panel(file, name, globals) {
  const ast = ts.createSourceFile(file, fs.readFileSync(path.join(app, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); let jsx;
  const walk = n => { if (ts.isJsxElement(n) && n.openingElement.tagName.getText(ast) === 'MemberTranslationField') jsx ??= n.getText(ast); ts.forEachChild(n, walk); };
  walk(ast); assert.ok(jsx?.includes('SyntheticPostTranslation'));
  const styles = ast.statements.filter(n => ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(ast) === 'styles'));
  return `import React from 'react';import {StyleSheet,Platform} from 'react-native';
    import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity,LocalizedPressable as Pressable} from '@/components/LocalizedText';
    import {MemberTranslationField} from '@/components/translation/MemberTranslationField';
    import {SyntheticPostTranslation} from '@/components/translation/SyntheticPostTranslation';
    import {AiPostMemberCommentTranslation} from '@/components/translation/AiPostMemberCommentTranslation';
    export function ${name}({state,action}) {const colors=state.colors,liveCurrentUserId=state.memberId;${globals}return (${jsx});}
    ${styles.map(n => n.getText(ast)).join('\n')}
    ${ast.statements.filter(n => ts.isFunctionDeclaration(n) && n.name?.text === 'getCommentA11ySummary').map(n => n.getText(ast)).join('\n')}`;
}
const panels = {
  'b01-synthetic-post': panel('components/PostCard.tsx', 'PostPanel', `const post={id:state.id,userId:state.ownerId,userName:state.actorName,
    content:state.ordinaryText,translationBody:state.caption,isSynthetic:state.synthetic},contentText=state.ordinaryText,postLabel="Original post";
    const useLivePostInteractions=state.live,canUseLiveIdentity=true,reactionAccount={isCurrent:()=>state.accessible},hidden=false,isAuthorHiddenByAdmin=false;
    const openPostDetail=()=>action({id:post.id,original:post.translationBody});`),
  'b01-synthetic-comment': panel('components/CommentsSheet.tsx', 'CommentPanel', `const comment={id:state.id,userId:state.ownerId,userName:state.actorName,
    text:state.caption,isSynthetic:state.synthetic},postId=state.parentId,usesLiveDeletion=state.live,canUseLiveIdentity=true,isPendingLiveComment=state.pending;
    const commentAccount={isCurrent:()=>state.accessible},isTranslationCurrent=()=>state.accessible,availableAction=state.action;
    const handleLongPress=()=>action({id:comment.id,original:comment.text,parentId:postId});`),
};
const files = ['scripts/fixtures/member-translation-synthetic-posts.tsx', 'scripts/fixtures/member-translation-synthetic-posts-ports.tsx',
  'scripts/fixtures/member-translation-service-secondary-ports.tsx', 'scripts/fixtures/member-translation-chat-context-ports.tsx',
  'scripts/fixtures/member-translation-fields-ports.tsx', 'scripts/fixtures/member-translation-runtime-ports.tsx',
  ...['components/PostCard.tsx', 'components/CommentsSheet.tsx', 'lib/translation/syntheticPostTranslationSource.ts', 'components/translation/SyntheticPostTranslation.tsx',
    'lib/translation/aiPostMemberCommentSource.ts', 'components/translation/AiPostMemberCommentTranslation.tsx',
    'components/translation/MemberTranslationField.tsx', 'components/translation/MemberTranslationControls.tsx', 'components/LocalizedText.tsx',
    'contexts/MemberTranslationContext.tsx', 'lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts',
    'lib/translation/memberTranslationRuntime.ts', 'lib/translation/memberTranslationSession.ts', 'lib/translation/memberTranslationTransport.ts',
    'lib/settings/useSettingsAccount.ts'].map(f => 'rork-2026-main/expo/' + f)];
async function bundle(enabled) {
  return (await esbuild.build({ entryPoints: [path.join(root, files[0])], bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'es2022',
    loader: { '.ttf': 'dataurl' }, nodePaths: [path.join(app, 'node_modules')], resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.json'],
    alias: { react: path.join(app, 'node_modules/react'), 'react-dom': path.join(app, 'node_modules/react-dom'), '@tanstack/react-query': path.join(app, 'node_modules/@tanstack/react-query'),
      '@': app, 'react-native': path.join(app, 'node_modules/react-native-web'), 'expo-router/react-navigation': ports,
      '@/contexts/AppAccessContext': ports, '@/lib/supabase/client': ports, '@/lib/api/client': ports, '@/lib/api/publicationAccount': ports,
      '@/contexts/ThemeContext': ports, '@/contexts/LanguageContext': ports },
    define: { 'process.env.EXPO_PUBLIC_SUPABASE_URL': JSON.stringify('https://abcdefghijklmnopqrst.supabase.co'), 'process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY': '"synthetic-public-key-not-a-credential"',
      'process.env.NODE_ENV': '"development"', 'process.env': '{}', __DEV__: 'false' }, plugins: [{ name: 'actual-synthetic-post-bindings', setup(build) {
      build.onResolve({ filter: /^b01-synthetic-/ }, args => ({ path: args.path, namespace: 'panels' }));
      build.onLoad({ filter: /.*/, namespace: 'panels' }, args => ({ contents: panels[args.path], loader: 'tsx', resolveDir: app }));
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
    if (url.pathname === '/sample.png') { res.setHeader('Content-Type', 'image/png'); fs.createReadStream(path.join(app, 'assets/images/welcome-user-love-mountain.png')).pipe(res); return; }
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
        const suffix = `?locale=${locale}&theme=${theme}${memberComments ? '&member=1' : ''}`, record = check => results.push({ name, check, status: 'PASS' });
        const button = async label => page.getByRole('button', { name: await page.evaluate(s => window.syntheticPostsFixture.uiText(s), label), exact: true });
        const shot = async stage => {
          await page.evaluate(() => document.fonts.ready); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
          await page.screenshot({ path: path.join(output, `${name}-${stage}.png`), fullPage: true });
        };
        if (memberComments) {
          await require('./member-translation-ai-member-comments-browser-cases.cjs')({ page, origin, suffix, locale, record, shot, button, expect });
          continue;
        }
        const restore = async () => {
          await page.evaluate(() => { const f = window.syntheticPostsFixture; f.set({ visible: false }); f.sourceDenied = false; f.hiddenId = null;
            f.holdSource = false; f.mode('approved'); f.appState('active'); f.focus(true); });
          await expect(page.getByTestId('surface')).toHaveCount(0);
          await page.evaluate(() => window.syntheticPostsFixture.set({ visible: true, accessible: true, live: true, synthetic: true, pending: false,
            idOverride: null, parentId: 'ai:00000000-0000-4000-8000-000000000002', ownerId: '00000000-0000-4000-8000-000000000003',
            memberId: '00000000-0000-4000-8000-000000000001', captionOverride: null }));
          await page.waitForFunction(() => window.syntheticPostsFixture.runtime.getViewKey() !== 'unavailable');
          await page.evaluate(() => window.syntheticPostsFixture.runtime.session.refresh()); await expect(await button('Translate text')).toHaveCount(1);
        };
        await page.goto(origin + '/off' + suffix); await page.getByTestId('surface').waitFor();
        await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        assert.equal(await page.evaluate(() => window.syntheticPostsFixture.stats.reads), 0);
        assert.deepEqual(await page.evaluate(() => window.syntheticPostsFixture.sourceReads), []); await shot('disabled');
        record('Shipping-off retains original text, image and hashtag with zero auth/source/provider reads');
        await page.goto(origin + '/on' + suffix); await page.waitForFunction(() => window.syntheticPostsFixture.runtime?.session.getScope());
        await page.evaluate(() => window.syntheticPostsFixture.runtime.session.refresh());
        await page.evaluate(async locale => { const s = window.syntheticPostsFixture.runtime.session;
          s.beginReview({ version: 'synthetic-v1', provider: 'cloudflare-workers-ai', locale, paragraphs: ['Synthetic mechanics fixture, not an approved privacy notice.'] }, locale);
          if (!await s.grant()) throw Error('Synthetic grant failed'); }, locale);
        await expect(await button('Translate text')).toHaveCount(1); assert.deepEqual(await page.evaluate(() => window.syntheticPostsFixture.calls), []);
        const imageBefore = await page.getByTestId('post-image').boundingBox();
        await (await button('Translate text')).click(); await expect(await button('Show original')).toHaveCount(1);
        assert.deepEqual((await page.evaluate(() => window.syntheticPostsFixture.calls))[0],
          { kind: 'synthetic-post', id: '00000000-0000-4000-8000-000000000002', field: 'caption', target: locale });
        const imageAfter = await page.getByTestId('post-image').boundingBox(); assert.equal(imageBefore.width, imageAfter.width); assert.equal(imageBefore.height, imageAfter.height);
        await expect(page.getByTestId('author')).toHaveText('Original Person'); await expect(page.getByTestId('hashtag')).toHaveText('#Newroz');
        await expect(page.getByTestId('surface')).not.toContainText('#Newroz');
        await expect(page.getByTestId('surface')).toContainText(await page.evaluate(() => window.syntheticPostsFixture.uiText('AI test')));
        assert.equal(await page.locator('[role="button"] [role="button"]').count(), 0); await shot('post-translated');
        record('Post translation sends only four reference fields and keeps AI marker, actor, hashtag and image size');
        const box = await (await button('Show original')).boundingBox(); assert.ok(box.width >= 44 && box.height >= 44);
        await page.locator('[data-testid^="post-open-"]').click();
        assert.match((await page.evaluate(() => window.syntheticPostsFixture.actions)).at(-1).original, /^AI test . A quiet afternoon/);
        record('48px independent translation control does not replace original post navigation data');
        await (await button('Show original')).click(); await expect(await button('Translate text')).toHaveCount(1);
        await page.evaluate(() => window.syntheticPostsFixture.set({ type: 'post_comment' })); await expect(await button('Translate text')).toHaveCount(1);
        await (await button('Translate text')).click(); await expect(await button('Show original')).toHaveCount(1);
        assert.equal((await page.evaluate(() => window.syntheticPostsFixture.calls)).at(-1).kind, 'synthetic-comment');
        await expect(page.getByTestId('surface')).toContainText(await page.evaluate(() => window.syntheticPostsFixture.uiText('AI test')));
        assert.equal(await page.locator('[role="button"] [role="button"]').count(), 0);
        const comment = page.locator('[data-testid^="comment-hold-report-"]'), commentBox = await comment.boundingBox();
        assert.ok(commentBox.height >= 44); await page.mouse.move(commentBox.x + 8, commentBox.y + 10); await page.mouse.down();
        await page.waitForTimeout(550); await page.mouse.up();
        assert.equal((await page.evaluate(() => window.syntheticPostsFixture.actions)).at(-1).id, 'ai:00000000-0000-4000-8000-000000000005');
        assert.match((await page.evaluate(() => window.syntheticPostsFixture.actions)).at(-1).original, /^AI test . A quiet afternoon/);
        await shot('comment-translated'); record('Comment translation retains AI marker and long-press uses original comment/parent IDs and text');
        await restore();
        for (const patch of [{ live: false }, { synthetic: false }, { pending: true }, { idOverride: 'local-comment-1' },
          { parentId: 'ai:00000000-0000-4000-8000-000000000099' }, { ownerId: '00000000-0000-4000-8000-000000000099' }, { captionOverride: 'Untrusted preview' }]) {
          await page.evaluate(patch => window.syntheticPostsFixture.set(patch), patch); await expect(await button('Translate text')).toHaveCount(0);
          await restore(); record('Non-source/ineligible comment remains original: ' + Object.keys(patch)[0]);
        }
        for (const mode of ['review', 'wrong-original']) {
          await page.evaluate(mode => window.syntheticPostsFixture.mode(mode), mode); await (await button('Translate text')).click();
          await expect(await button('Show original')).toHaveCount(0); await expect(page.getByTestId('surface')).toContainText('A quiet afternoon');
          await expect(page.getByText('MUST NOT DISPLAY')).toHaveCount(0); await restore(); record(mode + ' cannot display an unapproved translation');
        }
        for (const change of ['parent', 'text', 'actor', 'access', 'background', 'focus', 'account', 'unmount']) {
          await page.evaluate(() => window.syntheticPostsFixture.mode('hold')); await (await button('Translate text')).click();
          await expect(await button('Cancel translation')).toHaveCount(1); const before = await page.evaluate(() => window.syntheticPostsFixture.aborts);
          await page.evaluate(change => { const f = window.syntheticPostsFixture;
            if (change === 'parent') f.set({ parentId: 'ai:00000000-0000-4000-8000-000000000099' });
            if (change === 'text') f.set({ original: 'An edited exact original with a different meaning.' });
            if (change === 'actor') f.set({ ownerId: '00000000-0000-4000-8000-000000000099' });
            if (change === 'access') f.set({ accessible: false }); if (change === 'background') f.appState('background'); if (change === 'focus') f.focus(false);
            if (change === 'account') f.set({ memberId: '00000000-0000-4000-8000-000000000099' }); if (change === 'unmount') f.set({ visible: false });
          }, change);
          await page.waitForFunction(before => window.syntheticPostsFixture.aborts > before, before); await page.evaluate(() => window.syntheticPostsFixture.release());
          await expect(await button('Show original')).toHaveCount(0); await restore(); record(change + ' cancels pending work and rejects late output');
        }
        for (const field of ['sourceDenied', 'hiddenId']) {
          await page.evaluate(field => { const f = window.syntheticPostsFixture; f.set({ visible: false });
            if (field === 'sourceDenied') f.sourceDenied = true; else f.hiddenId = '00000000-0000-4000-8000-000000000002'; }, field);
          await expect(page.getByTestId('surface')).toHaveCount(0); await page.evaluate(() => window.syntheticPostsFixture.set({ visible: true }));
          await expect(await button('Translate text')).toHaveCount(0); await restore(); record(field + ' removes translation access');
        }
        await page.evaluate(() => { window.syntheticPostsFixture.set({ visible: false }); window.syntheticPostsFixture.holdSource = true; });
        await expect(page.getByTestId('surface')).toHaveCount(0); await page.evaluate(() => window.syntheticPostsFixture.set({ visible: true }));
        await page.waitForFunction(() => window.syntheticPostsFixture.sourcePending.length > 0); const aborts = await page.evaluate(() => window.syntheticPostsFixture.sourceAborts);
        await page.evaluate(() => window.syntheticPostsFixture.set({ visible: false })); await page.waitForFunction(n => window.syntheticPostsFixture.sourceAborts > n, aborts);
        await page.evaluate(() => { for (const done of window.syntheticPostsFixture.sourcePending.splice(0)) done(); });
        await page.waitForFunction(() => !window.syntheticPostsFixture.queryClient.getQueryCache().getAll().some(q => q.queryKey[0] === 'member-translation-synthetic-post-source'));
        record('Source requests abort and exact member text is removed from ephemeral query cache on departure');
        await page.evaluate(() => window.syntheticPostsFixture.unmount());
      } finally { await browser.close(); }
    }
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
    const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: memberComments ? 'LOCAL_AI_MEMBER_COMMENT_COMPONENTS_PASS' : 'LOCAL_SYNTHETIC_POST_COMPONENTS_PASS', passedChecks: results.length, variants: 5, results,
      errors, externalRequests: external, activation: false, deployment: false, realMemberData: false,
      sourceFiles: [...files, ...(memberComments ? ['scripts/member-translation-ai-member-comments-browser-cases.cjs'] : [])].map(file => ({ path: file, sha256: hash(path.join(root, file)) })), testSha256: hash(__filename),
      screenshots: fs.readdirSync(output).filter(f => f.endsWith('.png')).map(f => ({ path: path.relative(root, path.join(output, f)).replaceAll('\\', '/'), sha256: hash(path.join(output, f)) })),
      limits: ['Actual post/comment binding JSX/styles/components/source reader/runtime with synthetic identity/database/gateway ports. Not full logged-in/native routes or hosted acceptance.',
        'Shipping flags remain off. Synthetic translation is only a mechanics fixture, not provider or Sorani-language acceptance.'] };
    fs.writeFileSync(path.join(root, `docs/verification/b01-cloudflare-pilot-2026-10-16/local-${scope}-components-2026-10-18.json`), JSON.stringify(receipt, null, 2) + '\n');
    console.log(JSON.stringify({ status: receipt.status, passedChecks: results.length, screenshots: receipt.screenshots.length, errors, externalRequests: external }));
  } finally { await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
