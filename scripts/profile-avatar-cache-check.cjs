const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) };
const compile = (file, imports) => evaluate(ts.transpileModule(fs.readFileSync(root + file, 'utf8'), {
  compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, file, { imports });
const avatar = compile('components/Avatar.tsx', {
  react: { ...React, default: React }, 'react-native': { View: 'View', StyleSheet: { create: x => x, flatten: x => x ?? {} } },
  '@/components/LocalizedText': { LocalizedText: 'Text' },
  '@/components/LocalEventCoverPreview': { default: 'Preview' },
  '@/contexts/ThemeContext': { useTheme: () => ({ colors: { primary: '#123', secondary: '#eee' } }) },
});
const profileFile = root + 'app/(tabs)/profile/index.tsx';
const profile = ts.createSourceFile(profileFile, fs.readFileSync(profileFile, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const elements = [];
function visit(node) { if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(profile) === 'Avatar') elements.push(node); ts.forEachChild(node, visit); }
visit(profile); assert.equal(elements.length, 1);
function ownAvatar(platform, uri = 'https://fixture.test/own.jpg') {
  const source = ts.transpileModule('module.exports = ' + elements[0].getText(profile), {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const view = evaluate(source, 'own-avatar.jsx', { globals: { React, Avatar: 'Avatar', Platform: { OS: platform }, currentUser: { avatar: uri, name: 'Test Adult' }, styles: { avatar: { width: 74, height: 74 } }, colors: { secondary: '#eee' } } });
  return avatar.default(view.props);
}
function previewHarness(managed = false) {
  let state = null;
  const effects = [], layouts = [], events = [];
  const reader = { uri: 'file:///owned-cover.jpg', active: true, display: () => events.push('display'), settle: () => events.push('settle'), close: () => events.push('close') };
  const preview = compile('components/LocalEventCoverPreview.tsx', {
    react: { ...React, default: React, useState: () => [state, value => { state = value; }], useEffect: effect => effects.push(effect), useLayoutEffect: effect => layouts.push(effect) },
    'react-native': { View: 'View' }, 'expo-image': { Image: 'Image' },
    '@/lib/events/localEventCoverOwnership': { isManagedLocalEventCover: () => managed, acquireLocalEventCover: async () => { events.push('acquire'); return { uri: reader.uri }; } },
    '@/lib/events/localEventCoverDraft': { createLocalEventCoverReader: () => reader },
  }).default;
  return { render: props => preview(props), effects, layouts, events };
}
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.message }); } }
(async () => {
  for (const platform of ['android', 'ios', 'web']) await test(`${platform}: own avatar policy reaches the native image without changing URL`, () => {
    const forwarded = ownAvatar(platform); assert.equal(forwarded.type, 'Preview');
    const h = previewHarness(); const image = h.render(forwarded.props);
    assert.equal(image.type, 'Image'); assert.equal(image.props.source.uri, 'https://fixture.test/own.jpg');
    assert.equal(image.props.cachePolicy, platform === 'android' ? 'memory' : undefined);
    assert.equal(image.props.transition, platform === 'web' ? 0 : 200);
    image.props.onError(); image.props.onLoad(); assert.deepEqual(h.events, []);
  });
  await test('Other avatar callers keep default caching and blur', () => {
    const v = avatar.default({ uri: 'https://fixture.test/other.jpg', blurRadius: 12 });
    const image = previewHarness().render(v.props); assert.equal(image.props.cachePolicy, undefined); assert.equal(image.props.blurRadius, 12);
  });
  await test('Missing photo keeps initials without image requests', () => {
    const v = avatar.default({ uri: '  ', name: 'Test Adult', cachePolicy: 'memory' });
    assert.equal(v.type, 'View'); assert.equal(v.children[0].children[0], 'TA');
  });
  await test('Managed local photo stays hidden until acquired and retains display/settle/release lifecycle', async () => {
    const h = previewHarness(true), props = { uri: 'file:///owned-cover.jpg', style: {}, cachePolicy: 'memory' };
    assert.equal(h.render(props).type, 'View');
    const dispose = h.effects[0](); for (let i = 0; i < 4; i++) await Promise.resolve();
    const image = h.render(props); assert.equal(image.type, 'Image'); assert.equal(image.props.cachePolicy, 'memory');
    h.layouts.at(-1)(); image.props.onLoad(); dispose(); assert.deepEqual(h.events, ['acquire', 'display', 'settle', 'close']);
  });
  const failed = results.filter(x => x.status === 'FAIL').length;
  console.log(JSON.stringify({ test: 'profile-avatar-cache', passed: results.length - failed, failed, results }, null, 2));
  process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e.message); process.exitCode = 1; });
