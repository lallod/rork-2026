const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const ts = require('typescript');
const ExcelJS = require('../apps/web/node_modules/exceljs');

const root = path.resolve(__dirname, '..');
const work = path.join(root, 'tmp/c02-excel-client-20261015');
let evidence = path.join(root, 'docs/verification/c02-excel-client-2026-10-15');
const cache = new Map();
function load(file) {
  file = path.resolve(root, file);
  assert.ok(file.startsWith(root + path.sep));
  if (!path.extname(file)) file += '.ts';
  if (cache.has(file)) return cache.get(file);
  if (file.endsWith('.json')) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    cache.set(file, data);
    return data;
  }
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  new Function('require', 'module', 'exports', code)(name => name.startsWith('.')
    ? load(path.resolve(path.dirname(file), name))
    : require(require.resolve(name, { paths: [path.join(root, 'apps/web')] })), module, module.exports);
  cache.set(file, module.exports);
  return module.exports;
}
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(path.resolve(root, file));
const relative = file => path.relative(root, file).replaceAll(path.sep, '/');
const writeJson = (name, value) => fs.writeFileSync(path.join(evidence, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const controls = [
  'apps/web/app/admin/language-catalog.generated.json',
  'apps/web/app/admin/language-export.generated.json',
  'apps/web/app/admin/language-source.generated.json',
  'apps/web/app/admin/languageWorkbook.ts',
  'apps/web/app/admin/languageImport.ts',
  'apps/web/app/admin/languageImportTypes.ts',
  'apps/web/app/admin/languageReviewMetadata.ts',
  'apps/web/app/admin/languageTextRules.ts',
  'packages/shared/src/languageTemplateRules.ts',
  'packages/shared/src/providerEmailText.ts',
  'apps/web/app/admin/languageSavedDraft.ts',
  'apps/web/app/admin/languageAdminClient.ts',
  'packages/shared/src/languageDraftContract.ts',
  'packages/shared/src/languageDraftReadContract.ts',
  'supabase/candidates/c02-language-drafts/schema.sql',
  'supabase/candidates/c02-language-drafts/read.sql',
  'supabase/candidates/c02-language-drafts/gateway.ts',
  'supabase/candidates/c02-language-drafts/readGateway.ts',
  'scripts/admin-language-workflow-fixture.cjs',
];

async function review(bytes, filename, reference = null) {
  const importer = load('apps/web/app/admin/languageImport.ts');
  const writer = load('apps/web/app/admin/languageWorkbook.ts');
  const create = writer.createLanguageWorkbook;
  // Test-only dependency: the separately hash-pinned original export, never the received file.
  if (reference) writer.createLanguageWorkbook = async () => ({ workbook: reference });
  try { return await importer.reviewLanguageWorkbook(new Uint8Array(bytes).buffer, filename, 'ckb'); }
  finally { writer.createLanguageWorkbook = create; }
}

async function prepare() {
  assert.ok(!fs.existsSync(path.join(evidence, 'prepared.json')), 'Preserve the existing attempt');
  const reconciliation = load('apps/web/app/admin/language-source.generated.json');
  const source = `docs/verification/c02-language-export-2026-10-04/kurdlove-language-ckb-v3-${reconciliation.sourceHash.slice(0, 12)}.xlsx`;
  const bytes = read(source);
  const baselineReview = await review(bytes, path.basename(source));
  assert.equal(baselineReview.valid, true, JSON.stringify(baselineReview.issues));
  assert.equal(baselineReview.changes.length, 0);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes);
  const catalog = load('apps/web/app/admin/language-catalog.generated.json');
  const index = catalog.rows.findIndex(row => row.parameters.length === 0);
  assert.ok(index >= 0);
  const row = index + 2;
  const sheet = book.getWorksheet('Translations');
  const expected = [
    { sheet: 'Translations', cell: `B${row}`, field: 'Translation', id: catalog.rows[index].id,
      before: sheet.getCell(row, 2).value, after: `${sheet.getCell(row, 2).value} (C02)` },
    { sheet: 'Translations', cell: `C${row}`, field: 'Translator comment', id: catalog.rows[index].id,
      before: sheet.getCell(row, 3).value || '', after: 'C02_EXCEL_CLIENT_20261015 - \u0626\u0627\u0632\u0645\u0648\u0648\u0646 - local test only' },
  ];
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(evidence, { recursive: true });
  const copy = path.join(work, 'c02-excel-client-roundtrip.xlsx');
  fs.copyFileSync(path.resolve(root, source), copy, fs.constants.COPYFILE_EXCL);
  const prepared = { taskId: 'C02', recordedAt: new Date().toISOString(), source,
    copy: relative(copy), sourceSha256: sha(bytes), baselineReview: { valid: true, changes: 0 },
    sheets: book.worksheets.map(s => ({ name: s.name, rows: s.rowCount, columns: s.columnCount })),
    expected, controls: controls.map(file => ({ file, sha256: sha(read(file)) })),
    boundary: 'Existing product export and importer. No workbook cells edited by the test helper. No live import, approval or activation.' };
  assert.equal(sha(read(prepared.copy)), prepared.sourceSha256);
  writeJson('prepared.json', prepared);
  console.log(JSON.stringify(prepared, null, 2));
}

async function verify(options, suffix) {
  const preparedPath = path.resolve(root, options.prepared || path.join(evidence, 'prepared.json'));
  const prepared = JSON.parse(fs.readFileSync(preparedPath, 'utf8'));
  const input = path.resolve(root, options.input || prepared.copy);
  const sourceControls = controls.map(file => ({ file, sha256: sha(read(file)) }));
  const checks = [];
  async function check(name, fn) {
    try { await fn(); checks.push({ name, status: 'PASS' }); return true; }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); return false; }
  }
  const bytes = read(input), originalBytes = read(prepared.source);
  const importer = load('apps/web/app/admin/languageImport.ts');
  await check('Original workbook is unchanged', () => assert.equal(sha(read(prepared.source)), prepared.sourceSha256));
  const currentIdentity = load('apps/web/app/admin/language-source.generated.json').sourceHash;
  await check('Historical controls and explicit reference boundary are checked', () => {
    for (const control of prepared.controls || []) assert.equal(sha(read(control.file)), control.sha256, control.file);
    if (options['reference-export']) assert.equal(path.resolve(root, options['reference-export']), path.resolve(root, prepared.source));
    else if (prepared.sourceIdentity) assert.equal(currentIdentity, prepared.sourceIdentity);
  });
  await check('Excel saved different bytes in the isolated copy', () => assert.notEqual(sha(bytes), prepared.sourceSha256));
  let proposal, currentReview = null, draftReplay = null, comparedCells = 0;
  // Apply the product's bounded ZIP/XML checks before giving client bytes to ExcelJS.
  const archiveAccepted = await check('Both archives pass product validation before model loading', async () => {
    await importer.validateWorkbookArchive(new Uint8Array(originalBytes));
    await importer.validateWorkbookArchive(new Uint8Array(bytes));
  });
  if (archiveAccepted) {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes);
    const original = new ExcelJS.Workbook();
    await original.xlsx.load(originalBytes);
    const reference = options['reference-export'] ? original : null;
    await check('Reference workbook retains the prepared source identity', () => {
      if (prepared.sourceIdentity) assert.equal(original.getWorksheet('Guide').getCell('B25').value, prepared.sourceIdentity);
    });
    await check('All worksheet names and data dimensions are preserved', () => assert.deepEqual(
      book.worksheets.map(s => ({ name: s.name, rows: s.rowCount, columns: s.columnCount })), prepared.sheets));
    await check('Sheet protection and translation input cells are preserved', () => {
      for (const sheet of book.worksheets) assert.equal(sheet.sheetProtection.sheet, true, sheet.name);
      for (const value of prepared.expected) assert.equal(book.getWorksheet(value.sheet).getCell(value.cell).protection.locked, false, value.cell);
      for (const address of ['A2', 'B1']) {
        // OOXML omits protection for cells with the default locked=true setting.
        assert.equal(book.getWorksheet('Translations').getCell(address).protection?.locked ?? true, true);
        assert.deepEqual(book.getWorksheet('Translations').getCell(address).protection,
          original.getWorksheet('Translations').getCell(address).protection);
      }
    });
    await check('All cells outside the two intended edits are unchanged', () => {
      for (const sheet of original.worksheets) {
        const saved = book.getWorksheet(sheet.name);
        assert.ok(saved, sheet.name);
        for (let row = 1; row <= sheet.rowCount; row++) {
          for (let column = 1; column <= sheet.columnCount; column++) {
            const cell = sheet.getCell(row, column);
            if (prepared.expected.some(value => value.sheet === sheet.name && value.cell === cell.address)) continue;
            assert.deepEqual(saved.getCell(cell.address).value, cell.value, `${sheet.name}!${cell.address}`);
            comparedCells++;
          }
        }
      }
    });
    await check('The two edited cells retain exact Sorani and ASCII strings', () => {
      for (const value of prepared.expected) assert.equal(book.getWorksheet(value.sheet).getCell(value.cell).value, value.after, value.cell);
    });
    await check('Current product enforces the current catalogue independently of the pinned roundtrip fixture', async () => {
      currentReview = await review(bytes, path.basename(input));
      if (prepared.sourceIdentity && currentIdentity !== prepared.sourceIdentity) {
        assert.equal(currentReview.valid, false);
        assert.ok(currentReview.issueCount > 0);
        assert.equal(currentReview.fingerprint, '');
        assert.ok(currentReview.issues.some(value => value.sheet === 'Guide'));
      } else assert.equal(currentReview.valid, true, JSON.stringify(currentReview.issues));
    });
    await check('Pinned original export imports with no changed cells', async () => {
      const baseline = await review(originalBytes, path.basename(prepared.source), reference);
      assert.equal(baseline.valid, true, JSON.stringify(baseline.issues));
      assert.equal(baseline.changes.length, 0);
    });
    await check('Product importer accepts real Excel bytes against their pinned original export fixture', async () => {
      proposal = await review(bytes, path.basename(input), reference);
      assert.equal(proposal.valid, true, JSON.stringify(proposal.issues));
      assert.equal(proposal.issueCount, 0);
    });
    await check('Only the intended translation and comment are proposed', () => {
      assert.ok(proposal);
      assert.equal(proposal.changes.length, prepared.expected.length);
      for (const expected of prepared.expected) {
        const actual = proposal.changes.find(value => value.field === expected.field && value.id === expected.id);
        assert.ok(actual, JSON.stringify(proposal.changes));
        assert.equal(actual.before, expected.before);
        assert.equal(actual.after, expected.after);
      }
    });
    if (checks.every(c => c.status === 'PASS')) {
      await check('Repeated real-file review has the same exact diff and fingerprint', async () => {
        const repeated = await review(bytes, path.basename(input), reference);
        assert.deepEqual(repeated, proposal);
        assert.match(repeated.fingerprint, /^[a-f0-9]{64}$/);
      });
      for (const [name, cell, value, archiveRejected] of [
        ['Protected source', 'A2', 'C02 invalid source test', false],
        ['Source identity', 'E2', '0'.repeat(64), false],
        ['Empty translation', 'B2', '', false],
        ['Executable formula', 'C2', { formula: '1+1', result: 2 }, true],
        ['External hyperlink', 'C2', { text: 'test', hyperlink: 'https://example.invalid' }, true],
      ]) await check(`${name} is rejected in a disposable in-memory variant`, async () => {
        const invalid = new ExcelJS.Workbook();
        await invalid.xlsx.load(bytes);
        invalid.getWorksheet('Translations').getCell(cell).value = value;
        const changed = Buffer.from(await invalid.xlsx.writeBuffer());
        if (archiveRejected) await assert.rejects(() => review(changed, 'invalid.xlsx', reference), importer.WorkbookRejected);
        else {
          const rejected = await review(changed, 'invalid.xlsx', reference);
          assert.equal(rejected.valid, false);
          assert.ok(rejected.issueCount > 0);
          assert.equal(rejected.fingerprint, '');
        }
      });
      await check('Wrong locale is rejected for the unmodified client file', async () => {
        const rejected = await importer.reviewLanguageWorkbook(new Uint8Array(bytes).buffer, path.basename(input), 'en');
        assert.equal(rejected.valid, false);
        assert.equal(rejected.fingerprint, '');
        assert.ok(rejected.issues.some(value => value.sheet === 'Guide' && value.row === 3));
      });
      await check('Actual proposal draft replay produces one isolated draft and no activation', async () => {
        const { fixture } = require('./admin-language-workflow-fixture.cjs');
        const { proposalDraftChanges, loadSavedLanguageDraft, draftMatchesProposal } = load('apps/web/app/admin/languageSavedDraft.ts');
        const edited = proposal.changes.find(value => value.field === 'Translation');
        assert.ok(edited);
        assert.ok(proposal.changes.every(value => value.id === edited.id));
        const f = await fixture({ row: { id: edited.id, source: edited.source },
          catalogHash: original.getWorksheet('Guide').getCell('B9').value,
          mappingHash: original.getWorksheet('Guide').getCell('B10').value });
        let client;
        try {
          client = f.create({ fetch: async (url, init) => { await f.dispatch(url, init); throw new Error('Synthetic lost response'); } });
          await assert.rejects(() => client.write({ operation: 'create', base: f.config.base, changes: proposalDraftChanges(proposal) }), /unconfirmed/);
          const pending = client.pending();
          assert.ok(pending);
          client.close(); client = f.create();
          const replay = await client.retry();
          assert.equal(replay.replayed, true);
          assert.equal(f.requests.filter(value => value.body?.requestId === pending.payload.requestId).length, 2);
          const saved = await loadSavedLanguageDraft(client, replay.draftId, () => true);
          assert.equal(draftMatchesProposal(client, saved, proposal), true);
          assert.equal(saved.draft.state, 'draft');
          assert.equal(saved.draft.revision, 1);
          assert.equal((await f.sql('select count(*)::int n from language_private.drafts'))[0].n, 1);
          assert.equal((await f.sql('select count(*)::int n from language_private.revisions'))[0].n, 1);
          assert.equal((await f.sql('select count(*)::int n from language_release_private.artifacts'))[0].n, 0);
          assert.equal((await f.sql("select (value->>'sequence')::int n from language_release_private.heads"))[0].n, 0);
          assert.equal(f.memory.size, 0);
          draftReplay = { isolatedOnly: true, requests: 2, drafts: 1, revisions: 1, replayed: true, artifacts: 0, releaseSequence: 0 };
        } finally { client?.close(); await f.close(); }
      });
    }
  }
  await check('Received file, original export, preparation record and product controls remain unchanged', () => {
    assert.equal(sha(read(input)), sha(bytes));
    assert.equal(sha(read(prepared.source)), sha(originalBytes));
    assert.deepEqual(JSON.parse(read(preparedPath)), prepared);
    for (const control of sourceControls) assert.equal(sha(read(control.file)), control.sha256, control.file);
  });
  const result = { taskId: 'C02', recordedAt: new Date().toISOString(), status: checks.every(c => c.status === 'PASS') ? 'PASS' : 'FAIL',
    input: input.replaceAll(path.sep, '/'), bytes: bytes.length, prepared: relative(preparedPath),
    verifier: { file: relative(__filename), sha256: sha(read(__filename)) },
    source: prepared.source, sourceSha256: prepared.sourceSha256, savedSha256: sha(bytes),
    comparedUnchangedCells: comparedCells, sheets: prepared.sheets, dictionaryRows: prepared.dictionaryRows || null,
    sourceControls, checks, draftReplay, currentSourceIdentity: currentIdentity,
    pinnedReferenceFixture: Boolean(options['reference-export']),
    currentCatalogueImport: currentReview ? { valid: currentReview.valid, issueCount: currentReview.issueCount,
      issues: currentReview.issues, fingerprint: currentReview.fingerprint } : null,
    proposal: proposal ? { valid: proposal.valid, issueCount: proposal.issueCount, issues: proposal.issues,
      changes: proposal.changes, fingerprint: proposal.fingerprint } : null,
    boundary: 'Actual client bytes tested locally against the hash-pinned original export fixture when explicitly selected. This is not acceptance against a changed current catalogue, whose independent result is recorded separately. Negative variants exist only in memory. Draft replay uses isolated PGlite and synthetic session, not staging. No live write, approval, activation or app download.' };
  fs.mkdirSync(evidence, { recursive: true });
  writeJson(`verification-${suffix}.json`, result);
  console.log(JSON.stringify({ status: result.status, checks, comparedUnchangedCells: comparedCells,
    proposal: proposal ? { valid: proposal.valid, changes: proposal.changes, fingerprint: proposal.fingerprint } : null,
    currentCatalogueImport: currentReview ? { valid: currentReview.valid, issueCount: currentReview.issueCount } : null,
    draftReplay, report: relative(path.join(evidence, `verification-${suffix}.json`)) }, null, 2));
  if (result.status !== 'PASS') process.exitCode = 1;
}

const mode = process.argv[2], args = process.argv.slice(3), options = {};
assert.ok(['prepare', 'verify'].includes(mode), 'Use prepare or verify [suffix] [--prepared path --input path --output directory --reference-export path]');
const suffix = args.length && !args[0].startsWith('--') ? args.shift() : 'initial';
assert.match(suffix, /^[a-z0-9-]+$/);
while (args.length) {
  const key = args.shift();
  assert.ok(['--prepared', '--input', '--output', '--reference-export'].includes(key) && args.length && !args[0].startsWith('--'), 'Invalid verification option');
  assert.ok(!options[key.slice(2)], 'Duplicate verification option');
  options[key.slice(2)] = args.shift();
}
assert.ok(mode === 'verify' || !Object.keys(options).length, 'Preparation keeps its original evidence paths');
if (options.output) {
  evidence = path.resolve(root, options.output);
  assert.ok(evidence.startsWith(path.join(root, 'docs/verification') + path.sep), 'Evidence must stay within docs/verification');
}
(mode === 'prepare' ? prepare() : verify(options, suffix)).catch(error => { console.error(error); process.exitCode = 1; });
