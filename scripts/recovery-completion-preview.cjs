const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const esbuild = require('esbuild');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const relativeSource = 'rork-2026-main/expo/app/auth.tsx';
const source = fs.readFileSync(path.join(root, relativeSource), 'utf8');
const ast = ts.createSourceFile(relativeSource, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const screen = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'AuthScreen');
const render = screen?.body.statements.find(ts.isReturnStatement);
const styles = ast.statements.find(node => ts.isVariableStatement(node)
  && node.declarationList.declarations.some(declaration => declaration.name.getText(ast) === 'createStyles'));
assert.ok(render && styles, 'The real AuthScreen render and styles must exist');

// Render the exact product JSX without importing any authentication effects or clients.
const entry = `
import React, { useRef, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Animated, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from '@/components/LocalizedText';
import AppBrandBadge from '@/components/AppBrandBadge';
import { KurdLoveBrand } from '@/constants/brand';
import { Lock, Check } from 'lucide-react-native';
import { useLanguage, useTheme, options } from 'fixture-context';
import { SORANI_FONTS } from '@/lib/i18n/typography';
const Stack = { Screen: () => null };
${styles.getText(ast)}
function CompletionPreview() {
  const { colors } = useTheme(), { t, isRTL } = useLanguage();
  const { width, height } = useWindowDimensions();
  const styles = createStyles(colors), isCompact = width < 430;
  const scrollRef = useRef(null), insets = { top: 0, bottom: 0 };
  const isRecovering = true, recoveryStep = 'complete', isAdminRecovery = options.admin;
  const isRegister = false, isBusy = false, draftWarning = null, hasLegacyDraft = false, status = null;
  const sceneAnimatedStyle = { opacity: 1 };
  useLayoutEffect(() => {
    if (options.scale !== 1) {
      for (const node of document.querySelectorAll('[dir="auto"]')) {
        const computed = getComputedStyle(node);
        node.style.fontSize = (parseFloat(computed.fontSize) * options.scale) + 'px';
        node.style.lineHeight = (parseFloat(computed.lineHeight) * options.scale) + 'px';
      }
    }
  }, []);
  ${render.getText(ast)}
}
document.documentElement.lang = options.language;
document.documentElement.dir = options.language === 'ckb' ? 'rtl' : 'ltr';
document.body.style.background = useTheme().colors.background;
const fontStyle = document.createElement('style');
fontStyle.textContent = '@font-face{font-family:RudawRegular;src:url(' + SORANI_FONTS.RudawRegular + ')}@font-face{font-family:SoraniBold;src:url(' + SORANI_FONTS.SoraniBold + ')}';
document.head.append(fontStyle);
createRoot(document.getElementById('root')).render(<CompletionPreview />);
`;
const context = `
import { KurdLoveLight, MidnightRose } from '@/constants/colors';
import { translateTextNode } from '@/lib/i18n';
const query = new URLSearchParams(location.search);
export const options = {
  language: query.get('language') === 'ckb' ? 'ckb' : 'en',
  admin: query.get('context') === 'admin',
  dark: query.get('theme') === 'midnight',
  scale: query.get('scale') === '1.5' ? 1.5 : 1,
};
export function useLanguage() { return { language: options.language, isRTL: options.language === 'ckb', fontsReady: true, t: text => translateTextNode(text, options.language, true) }; }
export function useTheme() { return { colors: options.dark ? MidnightRose : KurdLoveLight }; }
`;

async function main() {
  const resolve = name => require.resolve(name, { paths: [app, path.join(root, 'apps/web'), root] });
  const result = await esbuild.build({
    absWorkingDir: root, stdin: { contents: entry, loader: 'tsx', resolveDir: app },
    bundle: true, jsx: 'automatic', write: false, outdir: path.join(root, 'tmp/recovery-completion-preview'),
    nodePaths: [path.join(app, 'node_modules'), path.join(root, 'apps/web/node_modules')],
    alias: { '@': app, 'react-native': 'react-native-web', 'lucide-react-native': 'lucide-react',
      react: path.dirname(resolve('react/package.json')), 'react-dom': path.dirname(resolve('react-dom/package.json')) },
    loader: { '.ttf': 'file' }, define: { 'process.env.NODE_ENV': '"development"', __DEV__: 'false' },
    plugins: [{ name: 'read-only-fixture-context', setup(build) {
      build.onResolve({ filter: /^(fixture-context|@\/contexts\/(LanguageContext|ThemeContext))$/ }, () => ({ path: 'context', namespace: 'fixture' }));
      build.onResolve({ filter: /^\.\/appLanguagePacks$/ }, () => ({ path: 'packs', namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({
        contents: args.path === 'packs' ? 'export const appLanguagePacks = { lookup: () => undefined };' : context,
        loader: 'ts', resolveDir: app,
      }));
    } }],
  });
  const assets = new Map(result.outputFiles.map(file => ['/' + path.basename(file.path), file.contents]));
  const identity = { source: relativeSource, sha256: crypto.createHash('sha256').update(source).digest('hex'),
    renderSha256: crypto.createHash('sha256').update(render.getText(ast)).digest('hex'),
    stylesSha256: crypto.createHash('sha256').update(styles.getText(ast)).digest('hex'),
    fixture: 'Exact product JSX/styles; fixed completed state, actual bundled translation/text/font/theme modules, downloaded packs disabled, no Auth or router runtime.',
    externalRequestsAllowed: false, realCredentials: false, passwordUpdates: 0 };
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Isolated recovery completion</title><style>html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/stdin.js"></script></body></html>';
  const server = http.createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'; frame-ancestors 'none'; form-action 'none'");
    if (request.method !== 'GET') { response.writeHead(405).end(); return; }
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (assets.has(pathname)) {
      response.setHeader('Content-Type', pathname.endsWith('.ttf') ? 'font/ttf' : 'application/javascript');
      response.end(assets.get(pathname)); return;
    }
    if (pathname === '/identity') { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(identity)); return; }
    if (pathname === '/') { response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end(html); return; }
    response.writeHead(404).end();
  });
  server.listen(Number(process.argv[2] || 0), '127.0.0.1', () => console.log(JSON.stringify({ origin: `http://127.0.0.1:${server.address().port}`, identity })));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
