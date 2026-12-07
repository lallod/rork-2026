const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const ts = require('typescript');
const ExcelJS = require('../apps/web/node_modules/exceljs');
const JSZip = require(require.resolve('jszip', { paths: [path.dirname(require.resolve('../apps/web/node_modules/exceljs'))] }));
const root = path.resolve(__dirname, '..'), cache = new Map();
function load(file) {
  file = path.resolve(root, file); assert.ok(file.startsWith(root + path.sep));
  if (!path.extname(file)) file += '.ts';
  if (cache.has(file)) return cache.get(file);
  if (file.endsWith('.json')) return JSON.parse(fs.readFileSync(file));
  const module = { exports: {} }, compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', compiled)(name => name.startsWith('.') ? load(path.resolve(path.dirname(file), name))
    : require(require.resolve(name, { paths: [path.join(root, 'apps/web')] })), module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const uuid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function fixture() { return { format: 'kurdlove.profile-choice-source.v1',
  scope: { environment: 'local-fixture', project: 'isolated-review', sourceLocale: 'en-US' }, capturedAt: '2026-10-07T00:00:00.000Z',
  groups: [{ id: uuid(1), slug: 'occupation', label: 'Occupation', description: 'Choose {count} fields.', active: true, sort_order: 2 },
    { id: uuid(2), slug: 'retired', label: 'Retired', description: null, active: false, sort_order: 1 }],
  options: [{ id: uuid(11), group_slug: 'occupation', value: 'engineer-code', label: 'Engineer', keywords: ['work', 'work'], active: true, sort_order: 2 },
    { id: uuid(12), group_slug: 'retired', value: '__proto__', label: '=SUM(A1)', keywords: [], active: true, sort_order: 1 }] }; }
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function main() {
  const out = process.argv.length > 2 ? require('./admin-language-draft-package.cjs').outputPath(process.argv.slice(2)) : path.join(root, 'tmp/c02-profile-choice-workbook-check');
  fs.mkdirSync(out, { recursive: true });
  const api = load('apps/web/app/admin/profileChoiceWorkbook.ts');
  const guards = load('apps/web/app/admin/languageImport.ts');
  const checks = [], check = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); console.error(name, error.message); } };
  const source = fixture(), original = JSON.stringify(source), exported = await api.profileChoiceWorkbookBytes(source, 'ckb-IQ');
  const baseline = Buffer.from(exported.buffer), asArray = bytes => new Uint8Array(bytes).buffer;
  const review = (bytes, input = source, locale = 'ckb-IQ', filename = exported.filename) => api.reviewProfileChoiceWorkbook(input, asArray(bytes), filename, locale);
  const mutate = async fn => { const book = new ExcelJS.Workbook(); await book.xlsx.load(baseline); await fn(book); return Buffer.from(await book.xlsx.writeBuffer()); };
  const raw = async fn => { const zip = await JSZip.loadAsync(baseline); await fn(zip); return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }); };
  const xml = (file, transform) => raw(async zip => zip.file(file, transform(await zip.file(file).async('string'))));
  const rowFor = (book, column, sourceText) => book.getWorksheet('Profile choices').getRows(2, exported.fields)
    .find(row => row.getCell(9).value === column && row.getCell(1).value === sourceText);
  const invalid = async (bytes, context = 'Invalid workbook') => { const value = await review(bytes); assert.equal(value.valid, false, context); assert.equal(value.proposal, null); assert.equal(value.preview, null); assert.equal(value.fingerprint, ''); assert.equal(value.comments.length, 0); };
  await check('Explicit JSON source intake keeps scope, identity and every field without live authority', async () => {
    const result = await api.readProfileChoiceSourceFile(asArray(Buffer.from(original)), 'source.JSON', 'ckb-IQ');
    assert.deepEqual(result.source, source); assert.equal(result.catalog.rows.length, 7);
    assert.equal(result.catalog.sourceFingerprint, exported.sourceFingerprint);
    assert.equal(result.catalog.sourceCompleteness, 'not-proven-by-snapshot');
  });
  await check('Source file extension, empty, oversize, invalid JSON and invalid UTF-8 fail closed', async () => {
    for (const [bytes, name] of [[Buffer.from(original), 'source.xlsx'], [Buffer.alloc(0), 'source.json'],
      [Buffer.alloc(api.PROFILE_CHOICE_SOURCE_MAX_BYTES + 1), 'source.json'], [Buffer.from('{bad'), 'source.json'],
      [Buffer.from([0xff, 0xfe]), 'source.json']]) await assert.rejects(api.readProfileChoiceSourceFile(asArray(bytes), name, 'ckb-IQ'));
  });
  await check('Unknown source fields, credentials, malformed identity and unregistered locales are rejected', async () => {
    for (const input of [{ ...source, token: 'PRIVATE' }, { ...source, groups: [{ ...source.groups[0], id: 'not-a-record' }] }]) {
      await assert.rejects(api.readProfileChoiceSourceFile(asArray(Buffer.from(JSON.stringify(input))), 'source.json', 'ckb-IQ'));
    }
    await assert.rejects(api.readProfileChoiceSourceFile(asArray(Buffer.from(original)), 'source.json', 'ar'));
  });
  await check('Empty source remains explicitly empty; no test records are injected', async () => {
    const empty = { ...source, groups: [], options: [] };
    const result = await api.readProfileChoiceSourceFile(asArray(Buffer.from(JSON.stringify(empty))), 'empty.json', 'en-US');
    assert.equal(result.catalog.rows.length, 0); assert.deepEqual(result.source, empty);
  });
  await check('Blank Sorani workbook roundtrip keeps every field missing and no approval', async () => {
    const result = await review(baseline); assert.equal(result.valid, true); assert.equal(result.preview.rows.length, 7);
    assert.equal(result.preview.missing.length, 7); assert.equal(result.preview.approval, 'not-granted'); assert.equal(result.proposal.changes.length, 0);
    assert.equal(result.preview.groups[0].options[0].selection.legacyLabelMode, 'Engineer');
  });
  await check('Workbook has two visible sheets, protected metadata, editable text, frozen header and RTL', async () => {
    const book = new ExcelJS.Workbook(); await book.xlsx.load(baseline);
    assert.deepEqual(book.worksheets.map(s => s.name), ['Guide', 'Profile choices']);
    const sheet = book.getWorksheet('Profile choices');
    assert.equal(sheet.getCell('B2').protection.locked, false); assert.equal(sheet.getCell('C2').protection.locked, false);
    assert.notEqual(sheet.getCell('D2').protection?.locked, false); assert.equal(sheet.getCell('B2').alignment.readingOrder, 'rtl');
    assert.equal(sheet.views[0].ySplit, 1); assert.equal(sheet.views[0].xSplit, 1); assert.equal(sheet.autoFilter, 'A1:M8');
    assert.equal(book.subject, api.PROFILE_CHOICE_WORKBOOK_FORMAT);
  });
  const edited = await mutate(book => {
    rowFor(book, 'label', 'Engineer').getCell(2).value = '\u0626\u06d5\u0646\u062f\u0627\u0632\u06cc\u0627\u0631';
    rowFor(book, 'description', 'Choose {count} fields.').getCell(2).value = '{count} \u0628\u0648\u0627\u0631';
    rowFor(book, 'keywords', 'work').getCell(2).value = '\u06a9\u0627\u0631';
    rowFor(book, 'label', 'Engineer').getCell(3).value = 'Human review is still pending.';
  });
  await check('Sorani label, description, keyword and comment import stay separate from stored identity', async () => {
    const result = await review(edited); assert.equal(result.valid, true); assert.equal(result.proposal.changes.length, 3);
    const option = result.preview.groups[0].options[0]; assert.equal(option.selection.valueMode, 'engineer-code'); assert.equal(option.selection.legacyLabelMode, 'Engineer');
    assert.deepEqual(option.originalKeywords, ['work', 'work']); assert.deepEqual(option.localizedKeywords, ['\u06a9\u0627\u0631']);
    assert.equal(result.comments.length, 1); assert.equal(result.preview.missing.length, 4);
    assert.equal(result.preview.groups[0].description.appUsage, 'not-fetched'); assert.equal(result.preview.groups[1].options[0].active, false);
    fs.writeFileSync(path.join(out, 'review.json'), JSON.stringify(result, null, 2) + '\n');
  });
  await check('Formula-like source and translation, markup and Sorani joining remain literal text', async () => {
    const text = '=SUM(A1) <b>\u0626\u200c\u0626\u200d\u0626</b>';
    const result = await review(await mutate(book => { rowFor(book, 'label', '=SUM(A1)').getCell(2).value = text; }));
    assert.equal(result.valid, true); assert.ok(result.proposal.changes.some(row => row.translation === text));
  });
  await check('Source, hashes, locale, group, activation and delivery metadata cannot be edited', async () => {
    for (const column of [1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) await invalid(await mutate(book => { book.getWorksheet('Profile choices').getCell(2, column).value = 'Changed'; }));
  });
  await check('Guide fingerprint, environment, timestamps and format are protected', async () => {
    for (const key of ['Format', 'Source fingerprint', 'Captured at (UTC)', 'Environment', 'Source authority']) await invalid(await mutate(book => {
      const sheet = book.getWorksheet('Guide'); sheet.eachRow(row => { if (row.getCell(1).value === key) row.getCell(2).value = 'Changed'; });
    }));
  });
  await check('Changed source values, keyword order, missing rows, capture or project reject old workbooks', async () => {
    for (const change of [s => s.options[0].value = 'other', s => s.options[0].keywords[1] = 'other', s => s.options.pop(),
      s => s.scope.project = 'other', s => s.capturedAt = '2026-10-07T01:00:00.000Z']) {
      const input = fixture(); change(input); const result = await review(edited, input); assert.equal(result.valid, false); assert.equal(result.preview, null);
    }
  });
  await check('Unknown, duplicate, missing and appended choice rows cannot become partial accepted imports', async () => {
    for (const change of [s => s.getCell('D2').value = 'unknown', s => s.getRow(3).values = s.getRow(2).values,
      s => s.spliceRows(2, 1), s => s.addRow(s.getRow(2).values)]) await invalid(await mutate(book => change(book.getWorksheet('Profile choices'))));
  });
  await check('Sorting rows retains stable proposal and comment fingerprints', async () => {
    const book = new ExcelJS.Workbook(); await book.xlsx.load(edited); const sheet = book.getWorksheet('Profile choices');
    const rows = sheet.getRows(2, exported.fields).map(row => row.values).reverse(); rows.forEach((row, index) => sheet.getRow(index + 2).values = row);
    const changed = await review(Buffer.from(await book.xlsx.writeBuffer())), original = await review(edited);
    assert.equal(changed.valid, true); assert.equal(changed.fingerprint, original.fingerprint); assert.deepEqual(changed.proposal, original.proposal);
  });
  await check('Blank proposals are missing but whitespace, changed parameters and long comments are invalid', async () => {
    for (const value of [' ', '{sender}', '{{count}}']) await invalid(await mutate(book => rowFor(book, 'label', 'Engineer').getCell(2).value = value), JSON.stringify(value));
    await invalid(await mutate(book => rowFor(book, 'description', 'Choose {count} fields.').getCell(2).value = 'No parameter'));
    await invalid(await mutate(book => book.getWorksheet('Profile choices').getCell('C2').value = 'x'.repeat(2001)));
  });
  await check('Formulas, hyperlinks, hidden rows/columns/sheets and merged cells are rejected before Excel parsing', async () => {
    for (const change of [s => s.getCell('B2').value = { formula: '1+1', result: 2 }, s => s.getCell('B2').value = { text: 'link', hyperlink: 'https://example.com' },
      s => s.getRow(2).hidden = true, s => s.getColumn(2).hidden = true, s => s.state = 'veryHidden', s => s.mergeCells('B2:C2')]) {
      await assert.rejects(review(await mutate(book => change(book.getWorksheet('Profile choices')))), guards.WorkbookRejected);
    }
  });
  await check('Unexpected attachments, XML entities, relationships, paths and oversized coordinates fail closed', async () => {
    const attacks = [() => raw(zip => zip.file('xl/vbaProject.bin', 'macro')), () => raw(zip => zip.file('private.txt', 'private')),
      () => xml('xl/worksheets/sheet2.xml', text => text.replace('?>', '?><!DOCTYPE worksheet [<!ENTITY x "entity">]>')),
      () => xml('xl/_rels/workbook.xml.rels', text => text.replace('<Relationship ', '<Relationship TargetMode="External" ')),
      () => xml('xl/worksheets/sheet2.xml', text => text.replace('r="B2"', 'r="N2"')),
      () => xml('xl/worksheets/sheet2.xml', text => text.replace('r="B2"', 'r="B10001"')),
      () => raw(zip => zip.file('../outside.xml', '<x/>'))];
    for (const attack of attacks) await assert.rejects(review(await attack()), guards.WorkbookRejected);
  });
  await check('Control characters are rejected before ExcelJS can silently normalize source text', async () => {
    for (const value of ['\u007f', '\u0085', '&#127;']) await assert.rejects(review(await xml('xl/sharedStrings.xml',
      text => text.replace('Engineer', 'Eng' + value + 'ineer'))), /control characters/);
  });
  await check('Profile and dictionary formats are separate, renamed or extra sheets are rejected', async () => {
    await assert.rejects(guards.validateWorkbookArchive(new Uint8Array(baseline)), guards.WorkbookRejected);
    await assert.rejects(review(await mutate(book => book.getWorksheet('Profile choices').name = 'Translations')), guards.WorkbookRejected);
    await assert.rejects(review(await mutate(book => book.addWorksheet('Hidden data'))), guards.WorkbookRejected);
    await assert.rejects(guards.validateWorkbookArchive(new Uint8Array(baseline), 'unknown'), guards.WorkbookRejected);
  });
  await check('Headers, non-text values, omitted guide rows and numeric keyword positions are rejected', async () => {
    await invalid(await mutate(book => book.getWorksheet('Profile choices').getCell('B1').value = 'Changed'));
    await invalid(await mutate(book => book.getWorksheet('Profile choices').getCell('B2').value = 123));
    await invalid(await mutate(book => book.getWorksheet('Guide').spliceRows(2, 1)));
    await invalid(await mutate(book => rowFor(book, 'keywords', 'work').getCell(10).value = 0));
  });
  await check('Rich text edits are flattened to exact non-executable text', async () => {
    const result = await review(await mutate(book => rowFor(book, 'label', 'Engineer').getCell(2).value = { richText: [{ text: 'Sorani ' }, { text: '\u0626\u200c\u0626', font: { bold: true } }] }));
    assert.equal(result.valid, true); assert.equal(result.proposal.changes[0].translation, 'Sorani \u0626\u200c\u0626');
  });
  await check('English export uses LTR, locale changes reject an old export, comments alone grant no translation', async () => {
    const result = await api.profileChoiceWorkbookBytes(source, 'en-US'), book = new ExcelJS.Workbook(); await book.xlsx.load(result.buffer);
    assert.equal(book.getWorksheet('Profile choices').getCell('B2').alignment.readingOrder, 'ltr');
    assert.equal((await review(Buffer.from(result.buffer), source, 'en-US', result.filename)).valid, true);
    assert.equal((await review(baseline, source, 'en-US')).valid, false);
    const commented = await review(await mutate(book => book.getWorksheet('Profile choices').getCell('C2').value = 'Reviewed later'));
    assert.equal(commented.proposal.changes.length, 0); assert.equal(commented.preview.missing.length, exported.fields);
  });
  await check('Sources and bytes are captured before asynchronous file validation', async () => {
    const input = fixture(), buffer = asArray(edited), pending = api.reviewProfileChoiceWorkbook(input, buffer, exported.filename, 'ckb-IQ');
    input.options[0].label = 'MUTATED'; new Uint8Array(buffer).fill(0);
    assert.deepEqual(await pending, await review(edited)); assert.equal(JSON.stringify(source), original);
  });
  await check('Invalid extension, empty ZIP and oversized compressed files fail before parsing', async () => {
    await assert.rejects(review(baseline, source, 'ckb-IQ', 'file.xls'));
    await assert.rejects(review(Buffer.alloc(21))); await assert.rejects(review(Buffer.alloc(5 * 1024 * 1024 + 1)));
  });
  await check('An oversized source is refused instead of silently dropping fields from export', async () => {
    const input = fixture(); input.options = Array.from({ length: 99 }, (_, index) => ({ ...input.options[0], id: uuid(100 + index), value: String(index), keywords: Array(100).fill('word') }));
    await assert.rejects(api.profileChoiceWorkbookBytes(input, 'ckb-IQ'), /row limit/);
  });
  await check('Unknown/private source fields and unsupported locales cannot be exported', async () => {
    const input = fixture(); input.options[0].metadata = { secret: 'PRIVATE' }; await assert.rejects(api.profileChoiceWorkbookBytes(input, 'ckb-IQ'));
    await assert.rejects(api.profileChoiceWorkbookBytes(source, 'ar'));
  });
  fs.writeFileSync(path.join(out, 'blank-ckb.xlsx'), baseline); fs.writeFileSync(path.join(out, 'proposal-ckb.xlsx'), edited);
  fs.writeFileSync(path.join(out, 'source-fixture.json'), original + '\n');
  const sources = ['apps/web/app/admin/profileChoiceWorkbook.ts', 'apps/web/app/admin/profileChoiceWorkbook.worker.ts',
    'apps/web/app/admin/languageWorkbook.ts', 'apps/web/app/admin/languageImport.ts', 'apps/web/app/admin/languageImportTypes.ts', 'packages/shared/src/profileChoiceReview.ts']
    .map(file => ({ file, sha256: hash(fs.readFileSync(path.join(root, file))) }));
  const report = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'), checks, sources,
    scope: 'Local source-bound XLSX export/import only; synthetic rows, no live database, approval, activation or UI connection.' };
  fs.writeFileSync(path.join(out, 'workbook-results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: report.ok, passed: checks.filter(row => row.status === 'PASS').length, total: checks.length, failures: checks.filter(row => row.status === 'FAIL') }));
  if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
