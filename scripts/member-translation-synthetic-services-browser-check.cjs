const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const esbuild = require('esbuild'), { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const ports = path.join(__dirname, 'fixtures/member-translation-synthetic-services-ports.tsx'), output = path.join(root, 'tmp/b01-synthetic-services-2026-10-18');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const route = path.join(app, 'app/service-profile.tsx'), ast = ts.createSourceFile(route, fs.readFileSync(route, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['ServiceReviewBody', 'ServiceRequestChoice', 'ServiceTagButton', 'normalizeServiceTagId'];
const code = `import React from 'react';import {View,StyleSheet,Platform} from 'react-native';
import {LocalizedText as Text,LocalizedTouchableOpacity as TouchableOpacity} from '@/components/LocalizedText';
import {useTheme,useLanguage} from ${JSON.stringify(ports)};
import {MemberTranslationField} from '@/components/translation/MemberTranslationField';
import {SyntheticServiceTranslation} from '@/components/translation/SyntheticServiceTranslation';
import {AiServiceMemberReviewTranslation} from '@/components/translation/AiServiceMemberReviewTranslation';
import {ServiceOfferingTranslation} from '@/components/translation/ServiceOfferingTranslation';
import {serviceTagLabel} from '@/lib/services/serviceTagLabel';\n` + ast.statements.filter(n =>
  ts.isFunctionDeclaration(n) && names.includes(n.name?.text) || ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(ast) === 'styles'))
  .map(n => 'export ' + n.getText(ast)).join('\n');
const files = ['scripts/fixtures/member-translation-synthetic-services.tsx', 'scripts/fixtures/member-translation-synthetic-services-ports.tsx', 'scripts/fixtures/member-translation-chat-context-ports.tsx',
  'scripts/fixtures/member-translation-chat-extras-ports.tsx', 'scripts/fixtures/member-translation-fields-ports.tsx', 'scripts/fixtures/member-translation-runtime-ports.tsx',
  ...['app/service-profile.tsx', 'lib/services/serviceTagLabel.ts', 'constants/serviceCategories.ts', 'constants/colors.ts', 'components/translation/ServiceDurationText.tsx',
    'components/translation/SyntheticServiceTranslation.tsx', 'components/translation/AiServiceMemberReviewTranslation.tsx', 'components/translation/ServiceOfferingTranslation.tsx',
    'lib/translation/syntheticServiceTranslationSource.ts', 'lib/translation/aiServiceMemberReviewSource.ts', 'lib/settings/useSettingsAccount.ts',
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
      'process.env.NODE_ENV': '"development"', 'process.env': '{}', __DEV__: 'false' }, plugins: [{ name: 'actual-synthetic-services', setup(build) {
      build.onResolve({ filter: /^b01-synthetic-services$/ }, args => ({ path: args.path, namespace: 'secondary' }));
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
        const button = async (label, scope = page) => scope.getByRole('button', { name: await page.evaluate(s => window.servicesFixture.uiText(s), label), exact: true });
        const shot = async stage => { await page.evaluate(() => document.fonts.ready);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, name + ' overflow');
          await page.screenshot({ path: path.join(output, `${name}-${stage}.png`), fullPage: true }); };
        const grant = async () => {
          await page.waitForFunction(() => window.servicesFixture.runtime?.session.getScope());
          await page.evaluate(() => window.servicesFixture.runtime.session.refresh());
          await page.evaluate(async locale => { const session=window.servicesFixture.runtime.session;
            session.beginReview({version:'synthetic-v1',provider:'cloudflare-workers-ai',locale,paragraphs:['Synthetic fixture copy, not an approved privacy notice.']},locale);
            if(!await session.grant())throw Error('Fixture grant failed');
          },locale);
        };
        const reset = async () => {
          await page.evaluate(()=>{const f=window.servicesFixture;f.set({visible:false});f.mode('approved');f.sourceDenied=false;f.sourceHidden=false;
            f.holdSource=false;f.sourcePending.splice(0).forEach(done=>done());f.focus(true);f.appState('active');});
          await expect(page.getByTestId('bio')).toHaveCount(0);
          await page.evaluate(()=>window.servicesFixture.set({visible:true,accessible:true,eligible:true,memberId:'00000000-0000-4000-8000-000000000001',
            providerId:'ai:00000000-0000-4000-8000-000000000002',ownerId:'00000000-0000-4000-8000-000000000004',reviewOwnerId:'00000000-0000-4000-8000-000000000005',
            bio:'Original service biography.',body:'AI test \u00b7 Original generated service review.',memberBody:'Original real member review.',status:'published'}));
          await page.waitForFunction(()=>window.servicesFixture.runtime.getViewKey()!=='unavailable');
          await page.evaluate(()=>window.servicesFixture.runtime.session.refresh());
          await expect(await button('Translate text')).toHaveCount(9);
        };
        await page.goto(origin+'/off'+suffix);await page.getByTestId('bio').waitFor();
        await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        assert.equal(await page.evaluate(()=>window.servicesFixture.sourceReads.length),0);
        assert.equal(await page.evaluate(()=>window.servicesFixture.stats.reads),0);
        await expect(page.getByTestId('generated-review')).toContainText('AI test');
        await expect(page.getByTestId('member-review')).toContainText('Original real member review.');
        await shot('disabled');record('Shipping off preserves all original service fields and makes no policy/source/provider requests');
        await page.goto(origin+'/on'+suffix);await page.getByTestId('bio').waitFor();
        await page.waitForFunction(()=>window.servicesFixture.runtime?.session.getScope());
        await page.evaluate(()=>window.servicesFixture.runtime.session.refresh());
        assert.equal(await page.evaluate(()=>window.servicesFixture.sourceReads.length),0);record('Unconsented member makes no extra source reads');
        await grant();await expect(await button('Translate text')).toHaveCount(9);
        assert.deepEqual(await page.evaluate(()=>window.servicesFixture.calls),[]);
        record('Nine actual detail/offer/duration/request/review controls become available only after synthetic consent');
        for(let i=0;i<9;i++){
          const controls=await button('Translate text');
          if(await controls.count()===0)break;
          await controls.first().click();
          await expect(await button('Cancel translation')).toHaveCount(0);
          await expect(await button('Show original')).not.toHaveCount(0);
        }
        await expect(await button('Show original')).toHaveCount(9);
        const calls=await page.evaluate(()=>window.servicesFixture.calls);
        for(const call of calls)assert.deepEqual(Object.keys(call).sort(),['field','id','kind','target']);
        for(const kind of ['synthetic-service','synthetic-service-review','ai-service-member-review'])assert.ok(calls.some(c=>c.kind===kind));
        assert.ok(calls.some(c=>c.field==='offering_0_name'));assert.ok(calls.some(c=>c.field==='offering_1_duration'));
        await expect(page.getByTestId('generated-review')).toContainText(await page.evaluate(()=>window.servicesFixture.uiText('AI test')));
        await expect(page.getByTestId('member-review')).not.toContainText(await page.evaluate(()=>window.servicesFixture.uiText('AI test')));
        await expect(page.getByTestId('offerings')).toContainText('EUR 50');await expect(page.getByTestId('offerings')).toContainText('EUR 25');
        await expect(page.getByText('AI test - Original Business',{exact:true})).toHaveCount(1);
        await expect(page.getByTestId('member-review')).toContainText('Original Member');record('Reference-only transport separates AI and real-member text, preserves business/author identity, AI label and prices');
        await page.getByTestId('service-profile-request-service-wedding-photography').click();
        await page.getByTestId('service-profile-request-service-portrait-session').click();
        assert.deepEqual(await page.evaluate(()=>window.servicesFixture.choices),['Wedding photography','Portrait session']);
        await expect(page.getByTestId('service-profile-request-service-portrait-session')).toHaveAttribute('aria-checked','true');
        await page.getByTestId('service-profile-tag-romanticcafes').click();await page.getByTestId('service-profile-tag-unknownbrand').click();
        assert.deepEqual(await page.evaluate(()=>window.servicesFixture.searches),['#romanticcafes','#UnknownBrand']);
        record('Translated choice labels submit original service names, selection and raw hashtag search keys');
        assert.equal(await page.locator('[role="button"] [role="button"]').count(),0);
        for(const control of await (await button('Show original')).all()){const box=await control.boundingBox();assert.ok(box.height>=44&&box.width>=44);}
        await shot('translated');record('Five EN/Sorani browser variants retain narrow layouts and 44/48px independent translation targets');
        for(const scope of ['bio','generated-review','member-review']){
          await (await button('Show original',page.getByTestId(scope))).click();
          await expect(await button('Translate text',page.getByTestId(scope))).toHaveCount(1);
        }
        await expect(page.getByTestId('generated-review')).toContainText('AI test \u00b7 Original generated service review.');
        await expect(page.getByTestId('member-review')).toContainText('Original real member review.');
        record('Restore original preserves the exact source and generated-only disclosure');
        for(const patch of [{status:'pending'},{status:'hidden'}]){
          await page.evaluate(p=>window.servicesFixture.set(p),patch);
          await expect(page.getByTestId('generated-review').getByTestId('member-translation-text')).toHaveCount(0);
          await expect(page.getByTestId('member-review').getByTestId('member-translation-text')).toHaveCount(0);
        }record('Pending/hidden reviews cannot translate even when the AI provider is visible');
        await reset();
        for(const mode of ['review','wrong-original']){
          await page.evaluate(mode=>window.servicesFixture.mode(mode),mode);
          await (await button('Translate text',page.getByTestId('member-review'))).click();
          await expect(await button('Cancel translation',page.getByTestId('member-review'))).toHaveCount(0);
          await expect(await button('Show original',page.getByTestId('member-review'))).toHaveCount(0);
          await expect(page.getByTestId('member-review')).toContainText('Original real member review.');
          await expect(page.getByText('SHOULD NEVER DISPLAY')).toHaveCount(0);
          record(mode+' response cannot overwrite real member review');await reset();
        }
        for(const change of ['text','access','background','focus','account','provider','owner','reviewer','unmount']){
          const scope=page.getByTestId(change==='reviewer'?'generated-review':'bio');
          await page.evaluate(()=>window.servicesFixture.mode('hold'));
          await (await button('Translate text',scope)).click();await expect(await button('Cancel translation',scope)).toHaveCount(1);
          const before=await page.evaluate(()=>window.servicesFixture.aborts);
          await page.evaluate(change=>{const f=window.servicesFixture;
            if(change==='text')f.set({bio:'Edited original biography.'});if(change==='access')f.set({accessible:false});
            if(change==='background')f.appState('background');if(change==='focus')f.focus(false);
            if(change==='account')f.set({memberId:'00000000-0000-4000-8000-000000000099'});
            if(change==='provider')f.set({providerId:'ai:00000000-0000-4000-8000-000000000099'});
            if(change==='owner')f.set({ownerId:'00000000-0000-4000-8000-000000000099'});
            if(change==='reviewer')f.set({reviewOwnerId:'00000000-0000-4000-8000-000000000099'});
            if(change==='unmount')f.set({visible:false});
          },change);
          await page.waitForFunction(before=>window.servicesFixture.aborts>before,before);
          await page.evaluate(()=>window.servicesFixture.release());await expect(await button('Show original')).toHaveCount(0);
          record(change+' cancels in-flight output and preserves original text');await reset();
        }
        for(const fault of ['sourceDenied','sourceHidden']){
          await page.evaluate(fault=>{const f=window.servicesFixture;f[fault]=true;f.set({visible:false});},fault);
          await expect(page.getByTestId('bio')).toHaveCount(0);
          await page.evaluate(()=>window.servicesFixture.set({visible:true}));
          await page.waitForFunction(()=>window.servicesFixture.sourceReads.length>0);
          await expect(await button('Translate text',page.getByTestId('bio'))).toHaveCount(0);
          await expect(await button('Translate text',page.getByTestId('generated-review'))).toHaveCount(0);
          record(fault+' prevents canonical AI source controls');await reset();
        }
        await page.evaluate(()=>window.servicesFixture.set({memberBody:'Stale preview',bio:'Stale biography'}));
        await expect(await button('Translate text',page.getByTestId('member-review'))).toHaveCount(0);
        await expect(await button('Translate text',page.getByTestId('bio'))).toHaveCount(0);
        record('Stale service and member-review previews cannot authorize current source text');await reset();
        await page.evaluate(()=>{const f=window.servicesFixture;f.set({visible:false});f.holdSource=true;});
        await expect(page.getByTestId('bio')).toHaveCount(0);await page.evaluate(()=>window.servicesFixture.set({visible:true}));
        await page.waitForFunction(()=>window.servicesFixture.sourcePending.length>0);
        const sourceAborts=await page.evaluate(()=>window.servicesFixture.sourceAborts);
        await page.evaluate(()=>window.servicesFixture.set({visible:false}));
        await page.waitForFunction(before=>window.servicesFixture.sourceAborts>before,sourceAborts);
        await page.evaluate(()=>{const f=window.servicesFixture;f.holdSource=false;f.sourcePending.splice(0).forEach(done=>done());});
        await expect(await button('Translate text')).toHaveCount(0);record('Aborted canonical source reads cannot attach after unmount');await reset();
        await page.evaluate(()=>window.servicesFixture.runtime.session.revoke());
        await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        await shot('revoked');record('Consent withdrawal removes all translated controls and returns originals');
        await page.evaluate(() => window.servicesFixture.unmount());
      } finally { await browser.close(); }
    }
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
    const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_SYNTHETIC_SERVICES_COMPONENTS_PASS', passedChecks: results.length, variants: 5, results,
      errors, externalRequests: external, activation: false, deployment: false, realMemberData: false,
      sourceFiles: files.map(file => ({ path: file, sha256: hash(path.join(root, file)) })), testSha256: hash(__filename),
      screenshots: fs.readdirSync(output).filter(f => f.endsWith('.png')).map(f => ({ path: path.relative(root, path.join(output, f)).replaceAll('\\', '/'), sha256: hash(path.join(output, f)) })),
      limits: ['Actual components/styles/i18n/runtime with synthetic identity, policy and gateway ports. Not full logged-in route, hosted or native acceptance.',
        'Shipping flags remain off; unknown tags stay original identifiers. Sample translated text is not a language-quality or provider-approval claim.'] };
    fs.writeFileSync(path.join(root, 'docs/verification/b01-cloudflare-pilot-2026-10-16/local-synthetic-services-components-2026-10-18.json'), JSON.stringify(receipt, null, 2) + '\n');
    console.log(JSON.stringify({ status: receipt.status, passedChecks: results.length, screenshots: receipt.screenshots.length, errors, externalRequests: external }));
  } finally { await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
