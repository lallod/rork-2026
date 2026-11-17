const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), cache = new Map();
function load(file) {
  file = path.resolve(root, file);
  if (!file.startsWith(root + path.sep)) throw new Error('Unexpected module');
  if (cache.has(file)) return cache.get(file);
  if (file.endsWith('.json')) return JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!file.endsWith('.ts')) file += '.ts';
  const module = { exports: {} };
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', compiled)(name => { assert.ok(name.startsWith('.')); return load(path.resolve(path.dirname(file), name)); }, module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const rules = load('apps/web/app/admin/languageTextRules.ts');
const { languageReviewIndex: index } = load('apps/web/app/admin/languageReviewMetadata.ts');
const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
const mapping = require('../apps/web/app/admin/language-export.generated.json');
const source = require('../apps/web/app/admin/language-source.generated.json');
const occurrence = (file, more = {}) => ({ file, line: 1, render: null, quantityBranch: null, ...more });
const checks = [];
function check(name, fn) { try { fn(); checks.push({ name, status: 'PASS' }); } catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); } }
check('Every source has explicit rules without becoming review ready or human approved', () => {
  assert.equal(index.sourceAvailable, true);
  for (const row of [...catalog.rows, ...mapping.dynamic, ...mapping.resources]) {
    const value = index.get(row.id, row.source);
    assert.equal(value.rules.version, rules.LANGUAGE_REVIEW_RULE_VERSION); assert.equal(value.rules.approval, 'blocked');
    assert.equal(value.reviewReady, false); assert.ok(value.rules.requiredReview.length > 0);
  }
});
check('Auth, safety, legal, billing and deletion ownership each require specialist review', () => {
  for (const [file, reviewClass] of [['rork-2026-main/expo/app/auth.tsx', 'auth'], ['rork-2026-main/expo/app/safety.tsx', 'safety'],
    ['rork-2026-main/expo/app/legal-consent.tsx', 'legal'], ['rork-2026-main/expo/app/premium.tsx', 'billing'],
    ['supabase/functions/delete-account-soft/index.ts', 'deletion']]) {
    const rule = rules.textReviewRules('runtime', 'Confirm', [occurrence(file)]);
    assert.ok(rule.requiredReview.includes(reviewClass)); assert.equal(rule.approval, 'blocked');
  }
});
check('Shared labels retain all critical requirements instead of a last-match override', () => {
  const rule = rules.textReviewRules('runtime', 'Confirm', [occurrence('rork-2026-main/expo/app/auth.tsx'), occurrence('rork-2026-main/expo/app/premium.tsx')]);
  assert.deepEqual(rule.requiredReview, ['auth', 'billing', 'legal']);
});
check('Unlocated and ordinary-file texts remain unclassified, not implicitly safe or unused', () => {
  for (const occurrences of [[], [occurrence('rork-2026-main/expo/app/events.tsx')]]) {
    const rule = rules.textReviewRules('runtime', 'Cancel', occurrences);
    assert.deepEqual(rule.requiredReview, ['unclassified']); assert.equal(rule.basis, 'unclassified-context');
    assert.equal(rule.approval, 'blocked'); assert.equal(rule.length, null);
  }
});
check('Quantity parameters and actual code branches are distinguished from general interpolation', () => {
  assert.equal(rules.textReviewRules('runtime', '{{count}} results', []).plural.mode, 'quantity-parameter-review');
  assert.equal(rules.textReviewRules('runtime', 'Hello {{name}}', []).plural.mode, 'named-interpolation');
  assert.equal(rules.textReviewRules('runtime', 'Results', []).plural.mode, 'literal-phrase-review');
  const branch = rules.textReviewRules('runtime', 'spot', [occurrence('example', { quantityBranch: { selector: 'count', line: 1, peerId: 'runtime.peer' } })]);
  assert.equal(branch.plural.mode, 'code-selected-quantity'); assert.deepEqual(branch.plural.peerIds, ['runtime.peer']);
});
check('Line constraints never become invented character limits or proof of fitting a screen', () => {
  const rule = rules.textReviewRules('runtime', 'Very long label', [occurrence('example', { render: { maxLines: 2, ellipsizeMode: 'tail' } })]);
  assert.equal(rule.length, null); assert.equal(rule.layout[0].maxLines, 2);
  assert.equal(rules.reviewLengthIssue(rule, 'x'.repeat(2000)), null); assert.match(rules.lengthRuleLabel(rule), /Visual review required/);
});
check('Resource limits match the existing repository submission checks, including keyword byte units', () => {
  const checker = fs.readFileSync('scripts/store-submission-package-check.cjs', 'utf8');
  for (const [key, limit] of Object.entries(rules.RESOURCE_TEXT_LIMITS)) {
    const property = key.replace('store.', '');
    const expected = limit.unit === 'utf8' ? `Buffer.byteLength(String(${property} ?? ""), "utf8") <= ${limit.limit}` : `String(${property} ?? "").length <= ${limit.limit}`;
    assert.ok(checker.includes(expected), key);
  }
});
check('UTF-8 Sorani and UTF-16 emoji limits are measured without trimming or clipping', () => {
  const keywords = rules.textReviewRules('resource', '', [], 'store.apple.keywords');
  assert.equal(rules.reviewLengthIssue(keywords, '\u0626'.repeat(50)), null);
  assert.ok(rules.reviewLengthIssue(keywords, '\u0626'.repeat(51)));
  const name = rules.textReviewRules('resource', '', [], 'store.apple.name');
  assert.equal(rules.reviewLengthIssue(name, '\ud83d\udc9a'.repeat(15)), null);
  assert.ok(rules.reviewLengthIssue(name, '\ud83d\udc9a'.repeat(16)));
});
check('Dynamic/native/push material requires adapters and cannot inherit a store character cap', () => {
  for (const [kind, key] of [['dynamic', undefined], ['resource', 'native.expo-location.locationWhenInUsePermission'], ['resource', 'push.privateMessageBody']]) {
    const rule = rules.textReviewRules(kind, 'Hello', [], key);
    assert.equal(rule.length, null); assert.equal(rule.plural.mode, 'adapter-required'); assert.equal(rule.approval, 'blocked');
  }
});
check('Source-bound layout and quantity details remain linked to actual occurrences', () => {
  for (const row of catalog.rows) {
    const expected = source.occurrences.filter(value => value.runtimeId === row.id && value.render);
    assert.equal(index.get(row.id).rules.layout.length, expected.length);
  }
  assert.ok(source.occurrences.some(value => value.render));
});
check('The bounded rule regression is registered without running a new full scan', () => {
  const stage = require('./master-scan-runner.cjs').stages.find(row => row.id === 'admin_language_review_rules');
  assert.equal(stage.risk, 'local'); assert.equal(stage.command, 'node scripts/admin-language-rule-check.cjs');
});
const all = catalog.rows.map(row => index.get(row.id).rules);
const report = { checkedAt: new Date().toISOString(), ok: checks.every(value => value.status === 'PASS'),
  scope: 'Local source-bound review requirements and length enforcement; not human approval, new runtime plural support or portal verification.',
  version: rules.LANGUAGE_REVIEW_RULE_VERSION, sourceHash: source.sourceHash,
  counts: { runtime: all.length, criticalContextEntries: all.filter(rule => rule.basis === 'located-critical-context').length,
    unclassifiedEntries: all.filter(rule => rule.basis === 'unclassified-context').length,
    explicitLineConstraints: source.occurrences.filter(value => value.render).length,
    quantityBranches: source.occurrences.filter(value => value.quantityBranch).length,
    quantityParameterEntries: all.filter(rule => rule.plural.mode === 'quantity-parameter-review').length,
    resourceLimits: Object.keys(rules.RESOURCE_TEXT_LIMITS).length }, checks };
if (process.argv.length > 2) { const out = outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'rule-results.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
