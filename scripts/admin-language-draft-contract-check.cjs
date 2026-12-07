const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');

const sourcePath = 'packages/shared/src/languageDraftContract.ts';
const source = fs.readFileSync(sourcePath, 'utf8');
const compiled = ts.transpileModule(source, {
  fileName: sourcePath, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const loaded = { exports: {} };
new Function('module', 'exports', 'require', compiled.outputText)(loaded, loaded.exports, () => {
  throw new Error('The wire contract must not load a storage or network dependency');
});
const { decodeLanguageDraftCommand: decode, languageDraftTransition: transition,
  LANGUAGE_DRAFT_FORMAT: format, LANGUAGE_DRAFT_LIMITS: limits } = loaded.exports;
const results = [];
function check(name, fn) {
  try { fn(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
const requestId = '01000000-0000-4000-8000-000000000001';
const draftId = '02000000-0000-4000-8000-000000000001';
const reviewEvidenceId = '03000000-0000-4000-8000-000000000001';
const id = `runtime.${'a'.repeat(64)}`;
const base = { locale: 'ckb-IQ', catalogHash: 'b'.repeat(64), mappingHash: 'c'.repeat(64) };
const proposal = () => ({ format, requestId, operation: 'create', base: { ...base },
  changes: [{ id, field: 'translation', value: '\u0626\u06ce\u0645\u06d5 \u0628\u0627\u0634\u06cc\u0646' }] });
const operation = op => ({ format, requestId, operation: op, draftId, expectedRevision: 1,
  ...(op === 'edit' ? { base: { ...base }, changes: proposal().changes } : {}),
  ...(op === 'approve' ? { reviewEvidenceId } : {}),
  ...(['reopen', 'archive'].includes(op) ? { reason: 'Review required' } : {}) });
const parse = value => decode(JSON.stringify(value));
const rejects = (value, code = 'INVALID_REQUEST') => assert.throws(() => parse(value), error => error.code === code);
const digest = value => crypto.createHash('sha256').update(parse(value).canonicalPayload).digest('hex');

check('Contract passes strict TypeScript, not only test transpilation', () => {
  const program = ts.createProgram([sourcePath], { strict: true, noEmit: true, skipLibCheck: true,
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'] });
  const errors = ts.getPreEmitDiagnostics(program).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.deepEqual(errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')), []);
});
check('Create and all five existing-draft command shapes parse', () => {
  assert.deepEqual(parse(proposal()).command, proposal());
  for (const op of ['edit', 'submit', 'approve', 'reopen', 'archive']) assert.deepEqual(parse(operation(op)).command, operation(op));
});
check('Canonical intent ignores JSON property order and request key but preserves operation', () => {
  const first = proposal();
  const reversed = Object.fromEntries(Object.entries(first).reverse());
  reversed.base = Object.fromEntries(Object.entries(first.base).reverse());
  reversed.changes = first.changes.map(item => Object.fromEntries(Object.entries(item).reverse()));
  reversed.requestId = '01000000-0000-4000-8000-000000000002';
  assert.equal(digest(first), digest(reversed));
  assert.notEqual(digest(first), digest(operation('edit')));
});
check('Canonical intent ignores workbook row order, not ID or field', () => {
  const first = proposal();
  first.changes.push({ id, field: 'comment', value: 'Context reviewed' },
    { id: `resource.${'d'.repeat(64)}`, field: 'translation', value: 'Native build review only' });
  const reversed = { ...first, changes: [...first.changes].reverse() };
  assert.equal(digest(first), digest(reversed));
  reversed.changes[0] = { ...reversed.changes[0], id: `dynamic.${'d'.repeat(64)}` };
  assert.notEqual(digest(first), digest(reversed));
});
for (const field of ['locale', 'catalogHash', 'mappingHash']) check(`Intent changes when ${field} changes`, () => {
  const next = proposal();
  next.base[field] = field === 'locale' ? 'en-US' : 'd'.repeat(64);
  assert.notEqual(digest(next), digest(proposal()));
});
check('Draft, expected revision and review proof are part of operation identity', () => {
  const next = operation('approve');
  for (const [key, value] of [['draftId', requestId], ['expectedRevision', 2], ['reviewEvidenceId', requestId]]) {
    assert.notEqual(digest(next), digest({ ...next, [key]: value }));
  }
});
check('Exact Sorani characters, ZWNJ, combining marks, spaces and line breaks survive', () => {
  const next = proposal();
  next.changes[0].value = ' \u0626\u06ce\u0645\u06d5\u200c\u06cc \u0646\u0627\u0648\u06cc\u064e\u06a9\n\ud83d\udc9a\r\n ';
  assert.equal(parse(next).command.changes[0].value, next.changes[0].value);
  assert.notEqual(digest(next), digest({ ...next, changes: [{ ...next.changes[0], value: next.changes[0].value.trim() }] }));
});
check('HTML and formula-shaped content remain plain text', () => {
  const next = proposal(); next.changes[0].value = '<script>not executed</script>\n=SUM(1,2)';
  assert.equal(parse(next).command.changes[0].value, next.changes[0].value);
});
check('Empty comments clear a comment without allowing blank translations', () => {
  const next = proposal(); next.changes = [{ id, field: 'comment', value: '' }];
  assert.equal(parse(next).command.changes[0].value, '');
  for (const value of ['', ' \n\t']) rejects({ ...next, changes: [{ id, field: 'translation', value }] });
});
check('Future canonical locale is syntax only, not registered/authorized/activated', () => {
  assert.equal(parse({ ...proposal(), base: { ...base, locale: 'sv-SE' } }).command.base.locale, 'sv-SE');
});
for (const locale of ['ckb_iq', 'ckb-iq', 'CKB-IQ', 'en US', '', '../ckb', 'x'.repeat(65)]) {
  check(`Invalid/noncanonical locale is rejected: ${locale || '(empty)'}`, () => rejects({ ...proposal(), base: { ...base, locale } }));
}
for (const key of ['actorId', 'role', 'aal', 'environment', 'projectRef', 'approved', 'isCritical', 'fingerprint', 'source', 'before']) {
  check(`Caller cannot supply ${key}`, () => rejects({ ...proposal(), [key]: 'untrusted' }));
}
check('Prototype-shaped and nested unknown fields are rejected', () => {
  rejects(JSON.parse(JSON.stringify(proposal()).replace('"operation":', '"__proto__":{"isAdmin":true},"operation":')));
  rejects({ ...proposal(), base: { ...base, fontUrl: 'https://invalid.example/font' } });
  rejects({ ...proposal(), changes: [{ ...proposal().changes[0], reviewed: true }] });
});
check('Missing, null, array and scalar request objects fail closed', () => {
  for (const value of [null, [], 1, 'text', {}, { ...proposal(), changes: undefined }, { ...proposal(), base: null }]) rejects(value);
});
check('Malformed JSON and wrong format fail without echoing input', () => {
  assert.throws(() => decode('{private-text'), error => error.message === 'INVALID_REQUEST');
  rejects({ ...proposal(), format: 'future.v2' });
  rejects({ ...proposal(), format: undefined });
});
check('Unknown operation, activation, rollback and deletion are not draft commands', () => {
  for (const op of ['activate', 'rollback', 'delete', 'setAdmin', '']) rejects({ ...operation('submit'), operation: op });
});
check('Only bounded lowercase UUID identities are accepted', () => {
  for (const value of ['not-a-uuid', '0'.repeat(36), draftId.toUpperCase().replace('8000', 'A000'), '../id', null]) {
    rejects({ ...proposal(), requestId: value });
    rejects({ ...operation('submit'), draftId: value });
    rejects({ ...operation('approve'), reviewEvidenceId: value });
  }
});
check('Catalog and mapping SHA-256 hashes are required and lowercase', () => {
  for (const value of ['a'.repeat(63), 'g'.repeat(64), 'A'.repeat(64), '', null, 1]) {
    rejects({ ...proposal(), base: { ...base, catalogHash: value } });
    rejects({ ...proposal(), base: { ...base, mappingHash: value } });
  }
});
check('Identity tokens reject trailing line endings rather than accepting a regex prefix', () => {
  for (const suffix of ['\n', '\r\n', '\u2028', '\u2029']) {
    rejects({ ...proposal(), requestId: requestId + suffix });
    rejects({ ...operation('submit'), draftId: draftId + suffix });
    rejects({ ...proposal(), base: { ...base, catalogHash: base.catalogHash + suffix } });
    rejects({ ...proposal(), changes: [{ id: id + suffix, field: 'comment', value: '' }] });
  }
});
check('Positive safe bounded revisions are mandatory, never coerced', () => {
  for (const expectedRevision of [0, -1, 1.5, '1', null, Number.MAX_SAFE_INTEGER, Infinity]) {
    rejects({ ...operation('edit'), expectedRevision });
  }
});
check('Creation cannot set revision/draft ID and approval cannot alter text', () => {
  rejects({ ...proposal(), draftId }); rejects({ ...proposal(), expectedRevision: 0 });
  rejects({ ...operation('approve'), changes: proposal().changes });
  rejects({ ...operation('submit'), reviewEvidenceId });
});
check('Review evidence and reopen/archive reason cannot be omitted', () => {
  rejects({ ...operation('approve'), reviewEvidenceId: undefined });
  for (const op of ['reopen', 'archive']) for (const reason of ['', ' \n', null, 'a'.repeat(limits.reason + 1)]) rejects({ ...operation(op), reason });
});
check('Changes must contain a bounded nonempty list of typed cells', () => {
  for (const changes of [[], {}, null, [null], [1], [proposal().changes], new Array(limits.changes + 1).fill(proposal().changes[0])]) {
    rejects({ ...proposal(), changes });
  }
});
check('Duplicate ID/field pairs are rejected even when their values match', () => {
  const next = proposal(); next.changes.push({ ...next.changes[0] }); rejects(next);
  next.changes[1].value = 'Different'; rejects(next);
});
check('IDs must use current source namespaces; fields cannot modify source metadata', () => {
  for (const badId of ['../file', `context.${'a'.repeat(64)}`, `runtime.${'a'.repeat(63)}`, '__proto__']) {
    rejects({ ...proposal(), changes: [{ ...proposal().changes[0], id: badId }] });
  }
  for (const field of ['source', 'critical', 'direction', 'params', 'approval', null]) {
    rejects({ ...proposal(), changes: [{ ...proposal().changes[0], field }] });
  }
});
check('Text limits match workbook limits; no silent truncation', () => {
  assert.equal(limits.comment, 2000); assert.equal(limits.text, 32767);
  for (const [field, limit] of [['translation', limits.text], ['comment', limits.comment]]) {
    const next = { ...proposal(), changes: [{ id, field, value: 'a'.repeat(limit) }] };
    assert.equal(parse(next).command.changes[0].value.length, limit);
    next.changes[0].value += 'a'; rejects(next);
  }
});
check('Cell values are strings, not rich objects, formulas, booleans or numbers', () => {
  for (const value of [1, true, null, {}, { formula: 'NOW()' }, ['text']]) rejects({ ...proposal(), changes: [{ id, field: 'translation', value }] });
});
check('Unpaired surrogates and invalid controls are rejected in all editable text', () => {
  for (const value of ['\u0000', '\ud800', '\udc00', '\ud800x', '\uffff']) {
    for (const field of ['translation', 'comment']) rejects({ ...proposal(), changes: [{ id, field, value }] });
    rejects({ ...operation('archive'), reason: value });
  }
});
check('UTF-8 bytes, not just JavaScript string length, enforce the transport limit', () => {
  const next = proposal();
  next.changes = Array.from({ length: 70 }, (_, index) => ({ id: `runtime.${index.toString(16).padStart(64, '0')}`,
    field: 'translation', value: '\u0626'.repeat(limits.text) }));
  assert.ok(JSON.stringify(next).length < limits.requestBytes);
  rejects(next, 'REQUEST_TOO_LARGE');
  assert.throws(() => decode(' '.repeat(limits.requestBytes + 1)), error => error.code === 'REQUEST_TOO_LARGE');
});
check('All existing catalog, dynamic and resource IDs fit the draft contract', () => {
  const catalog = JSON.parse(fs.readFileSync('apps/web/app/admin/language-catalog.generated.json', 'utf8'));
  const mapping = JSON.parse(fs.readFileSync('apps/web/app/admin/language-export.generated.json', 'utf8'));
  const next = proposal();
  next.base = { locale: 'ckb-IQ', catalogHash: catalog.sourceHash, mappingHash: mapping.sourceHash };
  next.changes = [...catalog.rows, ...mapping.dynamic, ...mapping.resources].map(row => ({ id: row.id, field: 'comment', value: 'Contract fixture only' }));
  assert.equal(parse(next).command.changes.length, 4765);
});
check('Complete state matrix rejects unsupported transitions including archived drafts', () => {
  const expected = { 'null:create': 'draft', 'draft:edit': 'draft', 'draft:submit': 'submitted',
    'submitted:record-review': 'submitted', 'submitted:approve': 'approved', 'submitted:reopen': 'draft', 'approved:reopen': 'draft',
    'draft:archive': 'archived', 'submitted:archive': 'archived', 'approved:archive': 'archived' };
  for (const state of [null, 'draft', 'submitted', 'approved', 'archived']) {
    for (const op of ['create', 'edit', 'submit', 'record-review', 'approve', 'reopen', 'archive']) {
      const key = `${state}:${op}`;
      if (expected[key]) assert.equal(transition(state, op), expected[key]);
      else assert.throws(() => transition(state, op), error => error.code === 'INVALID_TRANSITION');
    }
  }
});
check('Contract is not wired into live UI, a backend entry point or activation', () => {
  assert.ok(!fs.readFileSync('apps/web/app/admin/LanguageCenter.tsx', 'utf8').includes('languageDraftContract'));
  assert.ok(!fs.readFileSync('packages/shared/src/index.ts', 'utf8').includes('languageDraftContract'));
  assert.ok(!/\b(fetch|localStorage|sessionStorage|Deno|supabase)\s*[.(]/.test(source));
  assert.equal(fs.existsSync('supabase/functions/admin-language-drafts/index.ts'), false);
});
check('Focused contract checks are registered as local, not live writes', () => {
  const { stages } = require('./master-scan-runner.cjs');
  const stage = stages.find(item => item.id === 'admin_language_draft_contract');
  assert.equal(stage.risk, 'local'); assert.match(stage.command, /admin-language-draft-contract-check\.cjs$/);
});

const report = { checkedAt: new Date().toISOString(), scope: 'C02 wire syntax, canonical intent and state contract only; no live authorization or persistence',
  ok: results.every(result => result.status === 'PASS'), checks: results.length, results,
  sources: [sourcePath, 'scripts/admin-language-draft-contract-check.cjs'].map(file => ({ file,
    sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') })) };
const out = process.argv.indexOf('--out');
if (out !== -1) {
  const file = process.argv[out + 1]; if (!file) throw new Error('--out requires a filename');
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n');
}
for (const result of results) console.log(`${result.status} ${result.name}${result.detail ? ': ' + result.detail : ''}`);
console.log(JSON.stringify({ ok: report.ok, checks: report.checks, scope: report.scope }));
process.exitCode = report.ok ? 0 : 1;
