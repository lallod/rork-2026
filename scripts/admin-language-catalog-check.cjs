const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createSnapshot, syncSnapshot, inputs, literal, declaration } = require('./admin-language-snapshot.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const base = 'rork-2026-main/expo/lib/i18n/';
const contents = Object.fromEntries(inputs.map(file => [file, fs.readFileSync(file, 'utf8')]));
const original = createSnapshot(contents);
const checks = [];
function check(name, fn) {
  try { fn(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); }
}
function altered(file, transform) { return createSnapshot({ ...contents, [file]: transform(contents[file]) }); }

check('Generated artifact matches all registered source inputs', () => assert.deepEqual(syncSnapshot(true), original));
check('All exact runtime keys and manual overrides match independently loaded app dictionaries', () => {
  const legacy = loadSource(base + 'soraniLegacy.generated.ts').soraniLegacyTranslations;
  const manual = loadSource(base + 'soraniManual.ts').soraniManualTranslations;
  const runtime = { ...legacy, ...manual };
  assert.equal(original.rows.length, Object.keys(runtime).length);
  for (const row of original.rows) {
    assert.equal(row.translation, runtime[row.source].replace(/\r\n?/g, '\n'));
    assert.equal(row.origin, Object.hasOwn(manual, row.source) ? 'manual' : 'legacy');
  }
});
check('Runtime IDs remain stable across line-ending differences', () => {
  const unix = createSnapshot(Object.fromEntries(inputs.map(file => [file, contents[file].replace(/\r\n?/g, '\n')])));
  const windows = createSnapshot(Object.fromEntries(inputs.map(file => [file, contents[file].replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n')])));
  assert.deepEqual(windows, unix);
});
check('Translation change preserves ID but changes the catalog identity', () => {
  const next = altered(base + 'soraniManual.ts', source => source.replace('"Community language tools":', '"Community language tools": "Fixture translation", "Fixture second source":'));
  const before = original.rows.find(row => row.source === 'Community language tools');
  const after = next.rows.find(row => row.source === before.source);
  assert.equal(after.id, before.id); assert.equal(after.sourceHash, before.sourceHash); assert.notEqual(next.sourceHash, original.sourceHash);
});
check('Source edit creates a different ID, not a silently reused translation identity', () => {
  const next = altered(base + 'soraniManual.ts', source => source.replace('"Community language tools":', '"Community language tools revised":'));
  assert.notEqual(next.rows.find(row => row.source === 'Community language tools revised').id, original.rows.find(row => row.source === 'Community language tools').id);
});
for (const [name, code] of [
  ['computed property', 'export const X = { [run()]: "x" };'],
  ['function call', 'export const X = { "key": run() };'],
  ['spread', 'export const X = { ...unknown };'],
  ['duplicate key', 'export const X = { "key": "a", "key": "b" };'],
]) check(`AST rejects ${name} without executing it`, () => assert.throws(() => literal(declaration(code, 'X'))));
check('Missing input fails closed', () => assert.throws(() => createSnapshot({ ...contents, [base + 'soraniManual.ts']: undefined })));
check('Truncated source fails instead of silently emitting a partial dictionary', () => {
  assert.throws(() => altered(base + 'soraniManual.ts', () => 'export const soraniManualTranslations = { "label": "text",'));
});
check('Missing display name cannot create an unnamed preview language', () => {
  assert.throws(() => altered(base + 'index.ts', source => source.replace('label: "English"', 'label: ""')));
});
check('Malformed source dictionary is rejected', () => assert.throws(() => altered(base + 'soraniManual.ts', () => 'export const soraniManualTranslations = {};')));
check('Credential-shaped source values are not copied into the admin bundle', () => assert.throws(() => altered(base + 'soraniManual.ts', () => 'export const soraniManualTranslations = { "label": "sb_secret_fixturePrivateTokenOnly" };')));
check('HTML-like source is inert text, not evaluated markup', () => {
  const next = altered(base + 'soraniManual.ts', () => 'export const soraniManualTranslations = { "<img src=x onerror=alert(1)>": "<script>fixture</script>" };');
  assert.equal(next.rows.find(row => row.source.startsWith('<img')).translation, '<script>fixture</script>');
  const ui = fs.readFileSync('apps/web/app/admin/LanguageCenter.tsx', 'utf8');
  assert.ok(!ui.includes('dangerouslySetInnerHTML')); assert.ok(ui.includes('{row.source}'));
});
check('New locale cannot bypass the unimplemented runtime language adapter', () => {
  assert.throws(() => altered(base + 'index.ts', source => source.replace('code: "ckb"', 'code: "ar"')));
});
check('Direction, native name and locale come from the actual registry', () => {
  const sorani = original.languages.find(language => language.code === 'ckb');
  assert.equal(sorani.direction, 'rtl'); assert.equal(sorani.locale, 'ckb-IQ'); assert.equal(sorani.fallback, 'en');
  assert.match(sorani.nativeName, /[\u0600-\u06ff]/); assert.match(sorani.font, /Rudaw-Regular/); assert.match(sorani.font, /NotoSansArabic-Bold/);
  assert.equal(original.languages.find(language => language.code === 'en').direction, 'ltr');
});
check('No fabricated review, remote draft or compatibility approval', () => {
  for (const language of original.languages) {
    assert.equal(language.review, 'not-recorded'); assert.equal(language.remoteDrafts, 'not-implemented'); assert.equal(language.packCompatibility, 'not-implemented');
  }
});
check('Recorded coverage separates static, reused and dynamic counts', () => {
  const recorded = original.recordedCoverage;
  assert.equal(recorded.activeSourcesReused + recorded.activeSourcesTranslatedManually + recorded.activeSourcesTranslatedDynamically + recorded.activeSourcesMissing, recorded.activeUserVisibleSources);
  assert.ok(recorded.activeSourcesTranslatedDynamically > 0);
  assert.ok(!Object.hasOwn(recorded, 'activeCoveragePercent'));
});
check('Inconsistent recorded totals are rejected', () => {
  assert.throws(() => altered('docs/i18n/active-app-sorani-coverage-summary.json', source => JSON.stringify({ ...JSON.parse(source), activeUserVisibleSources: 1 })));
});
check('Invalid app version and font path are rejected', () => {
  assert.throws(() => altered('rork-2026-main/expo/app.json', source => JSON.stringify({ ...JSON.parse(source), expo: { version: 'unknown' } })));
  assert.throws(() => altered(base + 'typography.ts', source => source.replace('../../assets/fonts/Rudaw-Regular.ttf', '../../secrets/private.ttf')));
});
check('Sorani browser font matches the native bundled face byte-for-byte', () => {
  assert.deepEqual(fs.readFileSync('apps/web/public/fonts/Rudaw-Regular.ttf'), fs.readFileSync('rork-2026-main/expo/assets/fonts/Rudaw-Regular.ttf'));
});
check('Named parameters are retained without evaluating expressions', () => {
  const row = original.rows.find(item => item.source === '{{count}} attendees'); assert.deepEqual(row.parameters, ['count']);
});
const { selectLanguageRows, LANGUAGE_PAGE_SIZE } = loadSource('apps/web/app/admin/languageCatalog.ts');
check('Catalog is bounded to 30 rows per page', () => {
  const result = selectLanguageRows(original.rows, '', 'all', 0); assert.equal(LANGUAGE_PAGE_SIZE, 30); assert.equal(result.rows.length, 30); assert.equal(result.total, original.rows.length);
});
check('English, Sorani and stable IDs are searchable without network access', () => {
  const row = original.rows.find(item => item.source === 'Community language tools');
  for (const query of [row.source, row.translation, row.id]) assert.ok(selectLanguageRows(original.rows, query, 'all', 0).rows.some(item => item.id === row.id));
});
check('Source filter and empty result retain correct totals', () => {
  const result = selectLanguageRows(original.rows, '', 'legacy', 0); assert.equal(result.total, original.rows.filter(row => row.origin === 'legacy').length);
  const empty = selectLanguageRows(original.rows, 'fixtureNotARealEntry996', 'all', 500); assert.equal(empty.total, 0); assert.equal(empty.page, 0); assert.equal(empty.pages, 1);
});
check('Invalid and out-of-range page cannot escape the data window', () => {
  assert.equal(selectLanguageRows(original.rows, '', 'all', NaN).page, 0);
  assert.equal(selectLanguageRows(original.rows, '', 'all', -1).page, 0);
  const result = selectLanguageRows(original.rows, '', 'all', Number.MAX_SAFE_INTEGER); assert.equal(result.page, result.pages - 1);
});
check('Existing master-data editor stays mounted and language data is lazy-loaded', () => {
  const workspace = fs.readFileSync('apps/web/app/admin/MasterDataWorkspace.tsx', 'utf8');
  assert.ok(workspace.includes('dynamic(() => import("./LanguageCenter")'));
  assert.ok(workspace.includes('hidden={active !== 0}>{children}'));
  const ui = fs.readFileSync('apps/web/app/admin/LanguageCenter.tsx', 'utf8');
  assert.ok(!/client\.rpc|client\.from|localStorage|fetch\(/.test(ui));
  assert.ok(ui.includes('not a fresh full scan') && ui.includes('No remote draft or activation'));
});
console.log(JSON.stringify({ status: checks.every(check => check.status === 'PASS') ? 'PASS' : 'FAIL', count: checks.length, dictionaryEntries: original.rows.length, checks }, null, 2));
if (checks.some(check => check.status !== 'PASS')) process.exitCode = 1;
