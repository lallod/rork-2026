const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const ts = require('typescript');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), cache = new Map();
function load(file) {
  file = path.resolve(root, file); if (!file.startsWith(root + path.sep)) throw new Error('Unexpected module');
  if (!file.endsWith('.ts')) file += '.ts'; if (cache.has(file)) return cache.get(file);
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('require', 'module', 'exports', code)(name => { assert.ok(name.startsWith('.')); return load(path.resolve(path.dirname(file), name)); }, module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const evidence = load('apps/web/app/admin/languageReviewEvidence.ts');
const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
const mapping = require('../apps/web/app/admin/language-export.generated.json');
const source = require('../apps/web/app/admin/language-source.generated.json');
const binding = { locale: 'ckb', proposalFingerprint: 'a'.repeat(64), catalogHash: catalog.sourceHash,
  mappingHash: mapping.sourceHash, sourceHash: source.sourceHash, ruleVersion: 'kurdlove.text-review.v1' };
const proposal = { locale: 'ckb', valid: true, changes: [{ id: catalog.rows[0].id, field: 'Translation', after: 'fixture' }], issues: [], issueCount: 0, fingerprint: binding.proposalFingerprint };
const document = { name: 'review.txt', size: 7, sha256: 'e'.repeat(64) };
const form = { kind: 'external-review', reviewer: 'Isolated corrector fixture', reviewedAt: '2026-10-01T10:00:00.000Z',
  confirmations: { linguistic: true, context: true, critical: true } };
const now = new Date('2026-10-06T12:00:00.000Z');
const prepare = (b = binding, p = proposal, f = document, i = form) => evidence.prepareReviewRecord(b, p, f, i, now);
const checks = [];
async function check(name, fn) { try { await fn(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); } }
async function main() {
  await check('Exact bytes determine SHA-256 without parsing or normalizing Sorani', async () => {
    const bytes = new TextEncoder().encode('\u0626\u06d5\u200c\u06cc\n');
    const result = await evidence.identifyReviewFile('review.txt', bytes.length, bytes.buffer);
    assert.equal(result.sha256, crypto.createHash('sha256').update(bytes).digest('hex'));
    assert.notEqual(result.sha256, crypto.createHash('sha256').update('\u0626\u06d5\u06cc\n').digest('hex'));
    assert.deepEqual(Object.keys(result), ['name', 'size', 'sha256']);
  });
  await check('File byte limit, empty file and size mismatch are enforced before digest', async () => {
    for (const size of [0, -1, NaN, 1.2, evidence.REVIEW_FILE_LIMIT + 1]) assert.ok(evidence.reviewFileError('review.pdf', size));
    assert.equal(evidence.reviewFileError('review.pdf', evidence.REVIEW_FILE_LIMIT), null);
    await assert.rejects(() => evidence.identifyReviewFile('review.txt', 2, new Uint8Array(1).buffer));
  });
  await check('Unsafe filenames and executable/HTML formats are rejected; Unicode names preserved', () => {
    for (const name of ['a.html', 'a.exe', 'a.svg', '../a.pdf', 'C:\\a.txt', 'a.pdf\n', '\u202eexe.pdf', 'x'.repeat(241) + '.pdf']) assert.ok(evidence.reviewFileError(name, 2), name);
    for (const name of ['\u06a9\u0648\u0631\u062f\u06cc.txt', 'review.PDF', 'review.xlsx', 'review.png', 'review.jpg', 'review.jpeg']) assert.equal(evidence.reviewFileError(name, 2), null);
  });
  await check('Preparation uses the existing review contract and binds proposal plus three source identities', () => {
    const record = prepare(); assert.deepEqual(record.binding, binding); assert.deepEqual(record.file, document);
    assert.deepEqual(record.review, { ...form, evidenceHash: document.sha256 }); assert.equal(record.preparedAt, now.toISOString());
    assert.equal(record.status, 'local-preparation'); assert.equal(record.approval, 'not-granted'); assert.equal(record.activation, 'not-requested');
  });
  await check('Invalid, empty, wrong-language and replaced proposals cannot prepare a record', () => {
    for (const patch of [{ valid: false }, { issues: [{}] }, { issueCount: 1 }, { changes: [] }, { locale: 'en' }, { fingerprint: 'f'.repeat(64) }]) assert.throws(() => prepare(binding, { ...proposal, ...patch }));
  });
  await check('Malformed identities and unrecognized rule versions fail closed', () => {
    for (const key of ['proposalFingerprint', 'catalogHash', 'mappingHash', 'sourceHash']) {
      for (const value of ['', 'f'.repeat(64) + '\n', 'F'.repeat(64), null]) assert.throws(() => prepare({ ...binding, [key]: value }));
    }
    assert.throws(() => prepare({ ...binding, ruleVersion: 'next' }));
    assert.throws(() => prepare({ ...binding, locale: 'zz' }, { ...proposal, locale: 'zz' }));
    assert.throws(() => prepare(binding, proposal, { ...document, sha256: 'e'.repeat(64) + '\n' }));
  });
  await check('Incomplete confirmations, blank/oversized reviewer and unsupported review kind fail closed', () => {
    for (const patch of [{ reviewer: '' }, { reviewer: ' ' }, { reviewer: 'a'.repeat(201) }, { reviewer: 'x\u0000' }, { reviewer: '\ud800' }, { kind: 'automatic' }]) assert.throws(() => prepare(binding, proposal, document, { ...form, ...patch }));
    for (const key of ['linguistic', 'context', 'critical']) assert.throws(() => prepare(binding, proposal, document, { ...form, confirmations: { ...form.confirmations, [key]: false } }));
  });
  await check('Invalid and future review times are rejected rather than silently stamped as reviewed', () => {
    for (const reviewedAt of ['2026-02-30T10:00:00.000Z', '2026-01-01', '2026-10-06T12:00:00.001Z']) assert.throws(() => prepare(binding, proposal, document, { ...form, reviewedAt }));
    assert.doesNotThrow(() => prepare(binding, proposal, document, { ...form, reviewedAt: now.toISOString() }));
  });
  await check('Self-review is explicit and does not impersonate an external corrector', () => {
    assert.equal(prepare(binding, proposal, document, { ...form, kind: 'self-review' }).review.kind, 'self-review');
  });
  await check('Local receipt does not carry document contents, translation payload or server authority', () => {
    const result = prepare({ ...binding, approved: true }, proposal, { ...document, content: 'SECRET DOCUMENT' });
    const json = JSON.stringify(result); assert.ok(!json.includes('SECRET DOCUMENT')); assert.ok(!json.includes('"after"'));
    for (const key of ['draftId', 'expectedRevision', 'operation', 'requestId', 'reviewEvidenceId']) assert.equal(result[key], undefined);
    assert.throws(() => load('packages/shared/src/languageDraftContract.ts').decodeLanguageDraftCommand(json));
  });
  await check('Returned receipt does not retain mutable binding, file or confirmation objects', () => {
    const b = { ...binding }, f = { ...document }, i = structuredClone(form); const result = prepare(b, proposal, f, i);
    b.sourceHash = 'f'.repeat(64); f.sha256 = 'a'.repeat(64); i.confirmations.critical = false;
    assert.equal(result.binding.sourceHash, binding.sourceHash); assert.equal(result.file.sha256, document.sha256); assert.equal(result.review.confirmations.critical, true);
  });
  await check('Preparation has no network, persistence, content renderer or manual hash input', () => {
    const module = fs.readFileSync('apps/web/app/admin/languageReviewEvidence.ts', 'utf8');
    const ui = fs.readFileSync('apps/web/app/admin/LanguageEvidencePanel.tsx', 'utf8');
    assert.doesNotMatch(module + ui, /fetch\(|localStorage|sessionStorage|indexedDB|supabase|dangerouslySetInnerHTML|<iframe/);
    assert.match(ui, /generation\.current !== current/); assert.match(ui, /reader\.abort\(\)/); assert.match(ui, /URL\.revokeObjectURL/);
    assert.match(ui, /<button type="button" disabled title="A current saved draft/);
  });
  await check('Bounded evidence checks are registered as local, not a new full scan', () => {
    const stage = require('./master-scan-runner.cjs').stages.find(row => row.id === 'admin_language_review_evidence');
    assert.equal(stage.risk, 'local'); assert.equal(stage.command, 'node scripts/admin-language-evidence-check.cjs');
  });
  const report = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'),
    scope: 'Local opaque-file hashing and preparation; no reviewer authentication, document-content verification, server receipt or activation.', checks };
  if (process.argv.length > 2) { const out = outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'evidence-results.json'), JSON.stringify(report, null, 2) + '\n'); }
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
