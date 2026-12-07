const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const { chromium, webkit, expect } = require('../rork-2026-main/expo/node_modules/@playwright/test');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const receiptSuffix = process.argv.includes('--field-regression') ? '-field-regression' : '';
const output = path.join(root, 'tmp/b01-mobile-translation-2026-10-18' + receiptSuffix);
const manual = loadSource('rork-2026-main/expo/lib/i18n/soraniManual.ts').soraniManualTranslations;
const sources = ['scripts/fixtures/member-translation-mobile.tsx', 'scripts/member-translation-mobile-visual-check.cjs',
  'rork-2026-main/expo/components/translation/MemberTranslationControls.tsx',
  'rork-2026-main/expo/lib/translation/memberTranslationSession.ts', 'rork-2026-main/expo/lib/translation/memberTranslationText.ts',
  'rork-2026-main/expo/components/LocalizedText.tsx', 'rork-2026-main/expo/lib/i18n/soraniManual.ts'];
const label = (text, locale) => locale === 'ckb' ? manual[text] || text : text;
async function main() {
  fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({ entryPoints: [path.join(root, sources[0])], bundle: true, write: false, format: 'iife',
    platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', __DEV__: 'false' },
    loader: { '.ttf': 'dataurl' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.json'],
    plugins: [{ name: 'isolated-translation-ui', setup(build) {
      build.onResolve({ filter: /^react(?:-dom)?(?:\/|$)/ }, args => ({ path: require.resolve(args.path, { paths: [app] }) }));
      build.onResolve({ filter: /^react-native$/ }, () => ({ path: require.resolve('react-native-web', { paths: [app] }) }));
      build.onResolve({ filter: /^@\/contexts\/(ThemeContext|LanguageContext)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'js', contents: args.path.endsWith('ThemeContext')
        ? `export function useTheme(){const dark=new URLSearchParams(location.search).get('theme')==='dark';return {colors:dark?{foreground:'#f0f5f2',mutedForeground:'#b4c3bc',primary:'#7ac89e',border:'#405448',destructive:'#ff9990'}:{foreground:'#18251f',mutedForeground:'#52665a',primary:'#205c42',border:'#b8cabe',destructive:'#a22c25'}}}`
        : `const dictionary=${JSON.stringify(manual)};export function useLanguage(){const language=new URLSearchParams(location.search).get('locale')==='ckb'?'ckb':'en';return {language,isRTL:language==='ckb',fontsReady:true,t:text=>language==='ckb'?(dictionary[text]||text):text}}` }));
      build.onResolve({ filter: /^@\// }, args => {
        const target = path.join(app, args.path.slice(2));
        const file = [target, ...['.tsx','.ts','.js','/index.ts','/index.tsx'].map(ext => target + ext)]
          .find(file => fs.existsSync(file) && fs.statSync(file).isFile());
        if (!file) throw new Error('Missing fixture module: ' + args.path);
        return { path:file };
      });
    } }],
  });
  const code = bundle.outputFiles[0].contents;
  const fonts = {
    '/Rudaw-Regular.ttf': path.join(app, 'assets/fonts/Rudaw-Regular.ttf'),
    '/NotoSansArabic-Bold.ttf': path.join(app, 'assets/fonts/NotoSansArabic-Bold.ttf'),
  };
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
    @font-face{font-family:RudawRegular;src:url('/Rudaw-Regular.ttf')}@font-face{font-family:SoraniBold;src:url('/NotoSansArabic-Bold.ttf')}
    html,body{margin:0;font-family:Arial,sans-serif}*{box-sizing:border-box}</style></head><body><main id="root"></main><script src="/bundle.js"></script></body></html>`;
  const server = http.createServer((req, res) => {
    if (req.url === '/bundle.js') { res.setHeader('Content-Type','text/javascript'); res.end(code); return; }
    if (fonts[req.url]) { res.setHeader('Content-Type','font/ttf'); fs.createReadStream(fonts[req.url]).pipe(res); return; }
    res.setHeader('Content-Type','text/html; charset=utf-8'); res.end(html);
  });
  const results = [], unexpected = []; let serverClosed = false;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [engine, width, height, locale, theme] of [
      ['chromium',320,740,'en','light'], ['chromium',320,740,'ckb','light'],
      ['webkit',390,844,'en','light'], ['webkit',390,844,'ckb','dark'],
      ['chromium',412,915,'ckb','dark'], ['chromium',844,390,'en','dark'],
    ]) {
      const browser = await (engine === 'webkit' ? webkit : chromium).launch();
      const name = `${engine}-${width}x${height}-${locale}-${theme}`, errors = [], snapshots = [];
      let page;
      try {
        const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
        await context.route('**/*', route => {
          if (new URL(route.request().url()).origin === origin) return route.continue();
          unexpected.push(route.request().url()); return route.abort();
        });
        page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
        const button = text => page.getByRole('button', { name: label(text, locale), exact: true });
        const capture = async stage => {
          await page.evaluate(() => document.fonts.ready);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, name + ' overflow ' + stage);
          const boxes = await page.getByRole('button').evaluateAll(nodes => nodes.map(node => {const r=node.getBoundingClientRect();return {label:node.getAttribute('aria-label'),width:r.width,height:r.height}}));
          assert.ok(boxes.every(box => box.height >= 47 && box.width >= 43), name + ' touch targets ' + stage);
          const file = name + '-' + stage + '.png'; await page.screenshot({ path: path.join(output,file), fullPage: true }); snapshots.push(file);
        };
        await page.goto(origin + `/?locale=${locale}&theme=${theme}`);
        await expect(button('Review translation consent')).toBeVisible();
        const original = await page.evaluate(() => window.fixture.original);
        await expect(page.getByTestId('member-translation-body')).toHaveText(original);
        assert.deepEqual(await page.evaluate(() => window.fixture.calls), []);
        await capture('original');
        await button('Review translation consent').click(); await expect(button('Allow translation')).toBeVisible(); await capture('review');
        await button('Keep original').click(); assert.deepEqual(await page.evaluate(() => window.fixture.calls), []);
        await button('Review translation consent').click(); await button('Allow translation').click();
        await expect(button('Translate text')).toBeVisible(); await button('Translate text').click();
        await expect(button('Show original')).toBeVisible(); await capture('translated');
        await button('Show original').click(); await expect(page.getByTestId('member-translation-body')).toHaveText(original);
        await page.evaluate(() => window.fixture.failTranslation()); await button('Translate text').click();
        await expect(page.getByText(label('Translation unavailable. Original text is shown.', locale), {exact:true})).toBeVisible(); await capture('rejected');
        await page.evaluate(() => window.fixture.failWithdrawal()); await button('Withdraw translation consent').click();
        await expect(page.getByText(label('Translation is stopped here. Withdrawal is not yet confirmed on the server.',locale),{exact:true})).toBeVisible();
        await expect(button('Translate text')).toHaveCount(0); await capture('unconfirmed-withdrawal');
        await page.evaluate(() => window.fixture.restoreWithdrawal()); await button('Withdraw translation consent').click();
        await expect(button('Review translation consent')).toBeVisible(); await expect(button('Translate text')).toHaveCount(0);
        if (width === 320) {
          await button('Review translation consent').click();
          await page.evaluate(() => { for (const node of document.querySelectorAll('[dir="auto"]')) {
            const style = getComputedStyle(node); node.style.fontSize = parseFloat(style.fontSize) * 2 + 'px'; node.style.lineHeight = parseFloat(style.lineHeight) * 2 + 'px';
          } });
          await capture('large-text');
        }
        await page.evaluate(() => window.fixture.leave()); await expect(page.getByTestId('member-translation-text')).toHaveCount(0);
        await page.evaluate(() => window.fixture.dispose()); assert.deepEqual(errors, []);
        results.push({ name, status:'PASS', snapshots, errors });
      } catch (error) {
        console.error(JSON.stringify({name,errors,body:page ? await page.locator('body').innerText() : null}));
        if (page) await page.screenshot({path:path.join(output,name+'-failure.png'),fullPage:true});
        throw error;
      } finally { await browser.close(); }
    }
  } finally { await new Promise(resolve => server.close(resolve)); serverClosed = true; }
  assert.deepEqual(unexpected, []);
  const receipt = { recordedAt: new Date().toISOString(), taskId:'B01',status:'ISOLATED_MOBILE_UI_PASS',results,
    sourceFiles:sources.map(file => ({path:file,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')})),
    snapshotsDirectory:path.relative(root,output).replaceAll('\\','/'), externalRequests:unexpected,serverClosed,
    realMemberData:false,activation:false,deployment:false,
    limits:['Actual RN-web components, controller and localized text with isolated theme/language providers and synthetic ports.',
      'Chromium/WebKit mobile viewports are not physical Android/iPhone or native accessibility acceptance.',
      'No route, Supabase RPC, provider or real account is connected. Disclosure copy is explicitly synthetic, not an approved notice.'] };
  fs.writeFileSync(path.join(root,'docs/verification/b01-cloudflare-pilot-2026-10-16/local-mobile-ui-2026-10-18'+receiptSuffix+'.json'),JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify(receipt,null,2));
}
main().catch(error => { console.error(error); process.exitCode=1; });
