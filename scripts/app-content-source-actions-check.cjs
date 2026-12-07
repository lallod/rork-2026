const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');

const root = path.resolve(__dirname, '..');
const files = {
  content: 'rork-2026-main/expo/lib/api/content.ts',
  keys: 'rork-2026-main/expo/lib/api/queryKeys.ts',
  settings: 'rork-2026-main/expo/app/settings-detail.tsx',
  welcome: 'rork-2026-main/expo/app/welcome.tsx',
};
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
function sourceFunction(file, name, globals = {}) {
  const parsed = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const matches = [];
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) matches.push(node);
    ts.forEachChild(node, visit);
  }
  visit(parsed); assert.equal(matches.length, 1, name);
  return evaluate(matches[0].getText(parsed) + `\nmodule.exports = ${name};`, file, { globals });
}
function contentHarness({ enabled = true, rows = [], error = null } = {}) {
  const calls = [];
  const builder = { then(resolve, reject) { return Promise.resolve({ data: rows, error }).then(resolve, reject); } };
  for (const name of ['select', 'eq', 'in', 'order']) builder[name] = (...args) => {
    calls.push([name, ...plain(args)]); return builder;
  };
  const api = loadSource(files.content, { imports: { '@/lib/supabase/client': {
    isSupabaseAuthEnabled: () => enabled,
    supabase: { from(table) { calls.push(['from', table]); return builder; } },
  } } });
  return { ...api, calls };
}
const row = (locale, extra = {}) => ({ slug: 'policy', area: 'settings-help', title: ' Help ',
  body: ' Contact the support team. ', cta_label: ' Contact support ', locale, ...extra });
const destination = section => ({ pathname: '/settings-detail', params: { section } });
const newActions = [
  ['Report a concern', 'help'], ['Contact support', 'help'],
  ['Review privacy settings', 'safety'], ['Read safety guidance', 'guidelines'],
];
const legacyActions = [
  ['Open Premium', '/premium'], ['Open Swipe Filters', '/swipe-filters'],
  ['Open Blocked Users', destination('blocked')], ['Open Safety Center', destination('safety-center')],
  ['Open Legal & Privacy', destination('legal')], ['Open Privacy Policy', destination('privacy')],
  ['Open Terms of Service', destination('terms')],
];
function actionHarness({ current = true, pending = [] } = {}) {
  const routes = [], pendingLabels = new Set(pending);
  const forbidden = () => { throw Error('Navigation must not write, request verification or delete an account'); };
  const handle = sourceFunction(files.settings, 'handleAction', {
    settingsAccount: { isCurrent: () => current }, pendingActionLabels: pendingLabels,
    router: { push(route) { routes.push(plain(route)); } }, isLiveMode: true,
    setActionPending: forbidden, setSaveNotice: forbidden, saveLocalVerificationRequest: forbidden,
    exportAndSaveLivePersonalData: forbidden, confirmAccountDeletion: forbidden,
  });
  return { handle, routes };
}
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : path.join(root, 'tmp/c02-content-source-actions');
  fs.mkdirSync(out, { recursive: true });
  const checks = [];
  const check = async (name, run) => {
    try { await run(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); }
  };
  const config = sourceFunction(files.settings, 'configWithLiveContentBlocks');
  const classify = sourceFunction(files.welcome, 'getWelcomeVisualKey');
  const keys = loadSource(files.keys).queryKeys;

  await check('Disabled live mode uses the four welcome defaults and no network builder', async () => {
    const api = contentHarness({ enabled: false });
    const welcome = await api.fetchLiveAppContentBlocks('welcome');
    assert.equal(welcome.length, 4); assert.equal(welcome, api.getDefaultWelcomeContentBlocks());
    assert.deepEqual(plain(await api.fetchLiveAppContentBlocks('settings-help')), []);
    assert.deepEqual(api.calls, []);
  });
  await check('Query selects only source display fields, filters active/area/locales, and retains sort order', async () => {
    const api = contentHarness({ rows: [row('en')] });
    await api.fetchLiveAppContentBlocks('settings-help');
    assert.deepEqual(api.calls, [
      ['from', 'app_content_blocks'], ['select', 'slug,area,title,body,cta_label,locale'],
      ['eq', 'active', true], ['eq', 'area', 'settings-help'], ['in', 'locale', ['en', 'en-US']],
      ['order', 'sort_order', { ascending: true }], ['order', 'title', { ascending: true }],
    ]);
  });
  await check('Mixed remote rows cannot introduce translated, missing or unknown source locales', async () => {
    const locales = ['en', 'en-US', 'ckb-IQ', 'ckb', 'ar', 'en-GB', 'EN', '', null, undefined];
    const api = contentHarness({ rows: locales.map((locale, i) => row(locale, { slug: 'row-' + i })) });
    assert.deepEqual(plain((await api.fetchLiveAppContentBlocks('settings-help')).map(value => value.slug)), ['row-0', 'row-1']);
  });
  await check('Source strings are trimmed but behavior labels remain English; extra remote fields do not escape', async () => {
    const api = contentHarness({ rows: [row('en', { slug: ' policy ', cta_target: 'javascript:bad()',
      image_key: 'wrong-image', metadata: { private: 'never' } })] });
    assert.deepEqual(plain(await api.fetchLiveAppContentBlocks('settings-help')), [{ slug: 'policy',
      area: 'settings-help', title: 'Help', body: 'Contact the support team.', ctaLabel: 'Contact support' }]);
  });
  await check('Invalid source text is omitted and optional blank CTAs do not become buttons', async () => {
    const api = contentHarness({ rows: [row('en', { slug: null }), row('en', { title: ' ' }),
      row('en', { body: null }), row('en-US', { cta_label: ' ', area: null })] });
    const blocks = await api.fetchLiveAppContentBlocks('settings-help');
    assert.equal(blocks.length, 1); assert.equal(blocks[0].ctaLabel, undefined);
    assert.equal(blocks[0].area, 'settings-help');
  });
  await check('Welcome uses built-in source rows when only non-English rows or empty data remain', async () => {
    for (const rows of [null, [], [row('ckb-IQ')], [row('en', { title: '' })]]) {
      const api = contentHarness({ rows });
      assert.equal(await api.fetchLiveAppContentBlocks('welcome'), api.getDefaultWelcomeContentBlocks());
    }
  });
  await check('Settings retain existing fallback sections when no valid English source remains', async () => {
    const fallback = { title: 'Help', sections: [{ title: 'Support', body: 'Contact support' }] };
    for (const rows of [null, [], [row('ckb-IQ')], [row('en', { body: '' })]]) {
      const api = contentHarness({ rows });
      assert.equal(config(fallback, await api.fetchLiveAppContentBlocks('settings-help')), fallback);
    }
  });
  await check('Query errors remain errors even if remote data accompanies them', async () => {
    const error = new Error('content unavailable');
    for (const area of ['welcome', 'settings-help']) {
      const api = contentHarness({ error, rows: [row('en')] });
      await assert.rejects(api.fetchLiveAppContentBlocks(area), value => value === error);
    }
  });
  await check('Revised content cache identities exclude the old unfiltered data and remain area-specific', () => {
    const welcome = plain(keys.content.blocks('welcome'));
    assert.deepEqual(welcome, ['content', 'blocks', 'live', 'welcome', 'source-en-v1']);
    assert.notDeepEqual(welcome, ['content', 'blocks', 'live', 'welcome']);
    assert.notDeepEqual(welcome, plain(keys.content.blocks('settings-help')));
    assert.deepEqual(welcome, plain(keys.content.blocks('welcome')));
  });
  await check('Welcome and settings use the shared source-revision key, not separate stale keys', () => {
    assert.match(read(files.welcome), /queryKey: queryKeys\.content\.blocks\("welcome"\)/);
    assert.match(read(files.settings), /queryKey: queryKeys\.content\.blocks\(settingsContentArea\)/);
  });
  await check('All four previously unsupported CTAs route explicitly without any write side effects', () => {
    for (const [label, section] of newActions) {
      const test = actionHarness(); test.handle(label);
      assert.deepEqual(test.routes, [destination(section)]);
    }
  });
  await check('Seven existing navigation actions retain their original destinations', () => {
    for (const [label, route] of legacyActions) {
      const test = actionHarness(); test.handle(label); assert.deepEqual(test.routes, [route]);
    }
  });
  await check('Account changes and pending-action guards block all four new and seven existing navigation actions', () => {
    for (const [label] of [...newActions, ...legacyActions]) {
      for (const options of [{ current: false }, { pending: [label] }]) {
        const test = actionHarness(options); test.handle(label); assert.deepEqual(test.routes, []);
      }
    }
  });
  await check('Unrelated pending work does not disable a safe navigation action', () => {
    const test = actionHarness({ pending: ['Download My Data'] }); test.handle('Contact support');
    assert.deepEqual(test.routes, [destination('help')]);
  });
  await check('Translated labels, URLs, HTML and unknown actions cannot navigate or invoke a write', () => {
    const test = actionHarness();
    for (const label of [undefined, '', 'contact support', ' Contact support ', '\u067e\u06d5\u06cc\u0648\u06d5\u0646\u062f\u06cc',
      '/report', 'https://example.invalid', 'javascript:bad()', '<script>bad()</script>', 'Delete Account now']) test.handle(label);
    assert.deepEqual(test.routes, []);
  });
  await check('Fetched source flows through the actual settings adapter into the correct dispatcher branch', async () => {
    for (const [label, section] of newActions) {
      const api = contentHarness({ rows: [row('en-US', { cta_label: ` ${label} `, cta_target: '/report' })] });
      const result = config({ title: 'Help', sections: [] }, await api.fetchLiveAppContentBlocks('settings-help'));
      assert.equal(result.title, 'Help'); assert.equal(result.sections[0].actionLabel, label);
      const test = actionHarness(); test.handle(result.sections[0].actionLabel);
      assert.deepEqual(test.routes, [destination(section)]);
    }
  });
  await check('English source image classification survives mixed-language responses without changing welcome code', async () => {
    const rows = ['Dating', 'Services', 'Events', 'Safety'].flatMap((title, i) => [
      row('ckb-IQ', { slug: 'translated-' + i, title: '\u0626\u06d5\u0645' }),
      row('en', { slug: 'source-' + i, area: 'welcome', title }),
    ]);
    const api = contentHarness({ rows });
    assert.deepEqual(plain((await api.fetchLiveAppContentBlocks('welcome')).map(classify)), ['dating', 'services', 'events', 'safety']);
  });
  await check('Actual settings section buttons dispatch source labels while display remains localized', () => {
    const source = read(files.settings);
    assert.match(source, /LocalizedText as Text/);
    assert.match(source, /onPress=\{\(\) => handleAction\(section\.actionLabel\)\}/);
    assert.match(source, /sectionKey === "help"[\s\S]*?<SupportRequestForm/);
    assert.match(source, /if \(sectionKey === "safety"\)/);
  });
  const result = { checkedAt: new Date().toISOString(), ok: checks.every(check => check.status === 'PASS'), checks,
    sources: Object.values(files).map(file => ({ file, sha256: crypto.createHash('sha256').update(read(file)).digest('hex') })),
    scope: 'C02 source locale and four existing content CTAs only. Actual local API/dispatcher functions with mocked data; no live access, native UI acceptance, backend edits, language activation or publication.' };
  fs.writeFileSync(path.join(out, 'source-actions-results.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
