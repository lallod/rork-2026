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
const uuid = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const block = (n, overrides = {}) => ({ id: uuid(n), slug: `block-${n}`, area: 'welcome', title: 'Services',
  body: 'Find {count} providers in {{city}}.', cta_label: 'Open Safety Center', cta_target: '/settings-detail?section=safety-center',
  image_key: 'services', locale: 'en', active: true, sort_order: n, ...overrides });
const fixture = () => ({ format: 'kurdlove.app-content-source.v1', scope: {
  environment: 'local-fixture', project: 'isolated-review', sourceLocale: 'en-US' }, capturedAt: '2026-10-07T00:00:00.000Z',
  blocks: [block(1), block(2, { area: 'settings-privacy', title: '=SUM(A1)', cta_label: null, cta_target: null, image_key: '' }),
    block(3, { active: false, title: '', body: ' ', cta_label: '', cta_target: '', image_key: null }),
    block(4, { active: false, area: 'retired', title: 'Retired', body: 'Old content.', cta_label: null, cta_target: 'javascript:neverExecute()' })] });
const sorani = '\u0626\u06d5\u0645 \u062e\u0632\u0645\u06d5\u062a\u06d5';
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const asArray = bytes => new Uint8Array(bytes).buffer;
async function main() {
  const out = process.argv.length > 2 ? require('./admin-language-draft-package.cjs').outputPath(process.argv.slice(2)) : path.join(root, 'tmp/c02-app-content-workbook-check');
  fs.mkdirSync(out, { recursive: true });
  const api = load('apps/web/app/admin/appContentWorkbook.ts'), guards = load('apps/web/app/admin/languageImport.ts');
  const source = fixture(), original = JSON.stringify(source), exported = await api.appContentWorkbookBytes(source, 'ckb-IQ');
  const baseline = Buffer.from(exported.buffer), checks = [];
  const check = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); console.error(name, error.message); } };
  const review = (bytes, input = source, locale = 'ckb-IQ', filename = exported.filename) => api.reviewAppContentWorkbook(input, asArray(bytes), filename, locale);
  const mutate = async fn => { const book = new ExcelJS.Workbook(); await book.xlsx.load(baseline); await fn(book); return Buffer.from(await book.xlsx.writeBuffer()); };
  const raw = async fn => { const zip = await JSZip.loadAsync(baseline); await fn(zip); return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }); };
  const xml = (file, change) => raw(async zip => zip.file(file, change(await zip.file(file).async('string'))));
  const rowFor = (book, record, column) => book.getWorksheet('Content text').getRows(2, exported.fields)
    .find(row => row.getCell(7).value === uuid(record) && row.getCell(8).value === column);
  const invalid = async bytes => { const result = await review(bytes); assert.equal(result.valid, false); assert.equal(result.proposal, null);
    assert.equal(result.preview, null); assert.equal(result.fingerprint, ''); assert.deepEqual(result.comments, []); };
  await check('Explicit source file preserves all records without injecting live authority or credentials', async () => {
    const result = await api.readAppContentSourceFile(asArray(Buffer.from(original)), 'source.JSON', 'ckb-IQ');
    assert.deepEqual(result.source, source); assert.equal(result.catalog.rows.length, 7);
    assert.equal(result.catalog.sourceFingerprint, exported.sourceFingerprint); assert.equal(result.catalog.sourceCompleteness, 'not-proven-by-snapshot');
  });
  await check('Source extension, encoding, size, shape and locale are checked before review', async () => {
    for (const [bytes, name] of [[Buffer.from(original), 'source.xlsx'], [Buffer.alloc(0), 'source.json'],
      [Buffer.alloc(api.APP_CONTENT_SOURCE_MAX_BYTES + 1), 'source.json'], [Buffer.from('{bad'), 'source.json'], [Buffer.from([255, 254]), 'source.json'],
      [Buffer.from(JSON.stringify({ ...source, token: 'PRIVATE' })), 'source.json']])
      await assert.rejects(api.readAppContentSourceFile(asArray(bytes), name, 'ckb-IQ'));
    await assert.rejects(api.readAppContentSourceFile(asArray(Buffer.from(original)), 'source.json', 'ar'));
  });
  await check('Three visible sheets separate editable translations from protected source controls', async () => {
    const book = new ExcelJS.Workbook(); await book.xlsx.load(baseline);
    assert.deepEqual(book.worksheets.map(sheet => sheet.name), ['Guide', 'Content text', 'Content source']);
    assert.equal(book.subject, api.APP_CONTENT_WORKBOOK_FORMAT);
    const sheet = book.getWorksheet('Content text'); assert.equal(sheet.rowCount, 8); assert.equal(sheet.autoFilter, 'A1:M8');
    assert.equal(sheet.getCell('B2').protection.locked, false); assert.equal(sheet.getCell('C2').protection.locked, false);
    assert.notEqual(sheet.getCell('D2').protection?.locked, false); assert.equal(sheet.getCell('B2').alignment.readingOrder, 'rtl');
    assert.equal(sheet.views[0].xSplit, 1); assert.equal(sheet.views[0].ySplit, 1);
    assert.ok(book.worksheets.every(sheet => sheet.state === 'visible' && sheet.sheetProtection.sheet));
  });
  await check('Unchanged Sorani export stays explicitly untranslated and cannot activate content', async () => {
    const result = await review(baseline); assert.equal(result.valid, true); assert.equal(result.preview.missing.length, 7);
    assert.deepEqual(result.preview.blocks.map(row => row.source), source.blocks);
    assert.equal(result.preview.runtimeReady, false); assert.equal(result.preview.approval, 'not-granted');
    assert.equal(result.preview.activation, 'not-requested'); assert.deepEqual(result.proposal.changes, []);
  });
  await check('Null, empty and opaque machine fields remain distinct plain-text source evidence', async () => {
    const book = new ExcelJS.Workbook(); await book.xlsx.load(baseline); const sheet = book.getWorksheet('Content source');
    assert.equal(sheet.getCell('G3').value, 'null'); assert.equal(sheet.getCell('G4').value, '""');
    assert.equal(sheet.getCell('H3').value, '""'); assert.equal(sheet.getCell('H4').value, 'null');
    assert.equal(sheet.getCell('K3').value, 'null'); assert.equal(sheet.getCell('K4').value, 'blank');
    assert.equal(sheet.getCell('G5').value, '"javascript:neverExecute()"'); assert.equal(sheet.getCell('G5').type, ExcelJS.ValueType.String);
    assert.equal((await review(baseline)).preview.blocks[3].currentAppEligibility, false);
  });
  const edited = await mutate(book => {
    rowFor(book, 1, 'title').getCell(2).value = sorani;
    rowFor(book, 1, 'body').getCell(2).value = sorani + ' {{city}} {count}';
    rowFor(book, 1, 'cta_label').getCell(2).value = sorani + '\u200c';
    rowFor(book, 1, 'cta_label').getCell(3).value = 'Pending human action review.';
  });
  await check('All three fields and comments roundtrip without changing image selection or CTA dispatch values', async () => {
    const result = await review(edited); assert.equal(result.valid, true); assert.equal(result.proposal.changes.length, 3);
    assert.equal(result.preview.blocks[0].display.title.display, sorani);
    assert.equal(result.preview.blocks[0].display.body.display, sorani + ' {{city}} {count}');
    assert.equal(result.preview.blocks[0].behavior.visualTitle, 'Services'); assert.equal(result.preview.blocks[0].behavior.actionLabel, 'Open Safety Center');
    assert.deepEqual(result.preview.blocks.map(row => row.source), source.blocks); assert.equal(result.comments.length, 1);
    assert.equal(result.preview.missing.length, 4); assert.equal(result.preview.runtimeReady, false);
    fs.writeFileSync(path.join(out, 'review.json'), JSON.stringify(result, null, 2) + '\n');
  });
  await check('Protected text identity, hashes, locale, area, state, slug and review metadata cannot change', async () => {
    for (const column of [1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])
      await invalid(await mutate(book => book.getWorksheet('Content text').getCell(2, column).value = 'Changed'));
  });
  await check('Every machine-source column and guide scope/fingerprint is revalidated, not trusted sheet protection', async () => {
    for (let column = 1; column <= 11; column++)
      await invalid(await mutate(book => book.getWorksheet('Content source').getCell(2, column).value = 'Changed'));
    for (const key of ['Format', 'Locale', 'Source fingerprint', 'Environment', 'Source table', 'Captured at (UTC)', 'Human review'])
      await invalid(await mutate(book => book.getWorksheet('Guide').eachRow(row => { if (row.getCell(1).value === key) row.getCell(2).value = 'Changed'; })));
  });
  await check('Source text, URL, image, null state, identity, locale, capture and active-state changes invalidate old exports', async () => {
    for (const change of [s => s.blocks[0].title = 'Other', s => s.blocks[0].cta_target = '/other', s => s.blocks[0].image_key = 'other',
      s => s.blocks[1].cta_label = '', s => s.blocks[2].body = '', s => s.blocks[0].id = uuid(99), s => s.blocks[0].active = false,
      s => s.blocks[0].locale = 'en-US', s => s.blocks[0].sort_order++, s => s.scope.project = 'other', s => s.capturedAt = '2026-10-07T01:00:00.000Z']) {
      const input = fixture(); change(input); const result = await review(edited, input); assert.equal(result.valid, false); assert.equal(result.proposal, null);
    }
  });
  await check('Missing, duplicate, appended and unknown rows in all sheets reject the entire import', async () => {
    for (const name of ['Guide', 'Content text', 'Content source']) for (const change of [s => s.spliceRows(2, 1),
      s => s.addRow(s.getRow(2).values), s => s.getRow(3).values = s.getRow(2).values])
      await invalid(await mutate(book => change(book.getWorksheet(name))));
    await invalid(await mutate(book => book.getWorksheet('Content text').getCell('D2').value = 'unknown'));
  });
  await check('Sorting rows in every sheet preserves stable proposal and comment identity', async () => {
    const book = new ExcelJS.Workbook(); await book.xlsx.load(edited);
    for (const sheet of book.worksheets) { const rows = sheet.getRows(2, sheet.rowCount - 1).map(row => row.values).reverse();
      rows.forEach((value, index) => sheet.getRow(index + 2).values = value); }
    const sorted = await review(Buffer.from(await book.xlsx.writeBuffer())), before = await review(edited);
    assert.equal(sorted.valid, true); assert.equal(sorted.fingerprint, before.fingerprint); assert.deepEqual(sorted.proposal, before.proposal);
  });
  await check('Missing/renamed/repeated parameters, whitespace and long comments are invalid', async () => {
    for (const value of [' ', 'No parameters', '{count} {city}', '{count} {{city}} {count}', '{sender} {{city}}'])
      await invalid(await mutate(book => rowFor(book, 1, 'body').getCell(2).value = value));
    await invalid(await mutate(book => rowFor(book, 1, 'title').getCell(2).value = '{sender}'));
    await invalid(await mutate(book => rowFor(book, 1, 'title').getCell(3).value = 'x'.repeat(2001)));
  });
  await check('Formula-like text, markup, Sorani joining and rich text remain literal, never commands', async () => {
    const value = '=SUM(A1) <b>\u0626\u200c\u0626\u200d\u0626</b>';
    const result = await review(await mutate(book => rowFor(book, 2, 'title').getCell(2).value = value));
    assert.equal(result.valid, true); assert.equal(result.proposal.changes[0].translation, value);
    const rich = await review(await mutate(book => rowFor(book, 1, 'title').getCell(2).value = { richText: [{ text: sorani }, { text: '\u200c', font: { bold: true } }] }));
    assert.equal(rich.valid, true); assert.equal(rich.proposal.changes[0].translation, sorani + '\u200c');
  });
  await check('Formulas, links, hidden rows/columns/sheets and merged cells reject before workbook modeling', async () => {
    for (const change of [s => s.getCell('B2').value = { formula: '1+1', result: 2 },
      s => s.getCell('B2').value = { text: 'link', hyperlink: 'https://example.com' }, s => s.getRow(2).hidden = true,
      s => s.getColumn(2).hidden = true, s => s.state = 'veryHidden', s => s.mergeCells('B2:C2')])
      await assert.rejects(review(await mutate(book => change(book.getWorksheet('Content text')))), guards.WorkbookRejected);
  });
  await check('Attachments, XML entities, external references and out-of-range coordinates fail closed', async () => {
    const attacks = [() => raw(zip => zip.file('xl/vbaProject.bin', 'macro')), () => raw(zip => zip.file('private.txt', 'private')),
      () => xml('xl/worksheets/sheet2.xml', text => text.replace('?>', '?><!DOCTYPE worksheet [<!ENTITY x "entity">]>')),
      () => xml('xl/_rels/workbook.xml.rels', text => text.replace('<Relationship ', '<Relationship TargetMode="External" ')),
      () => xml('xl/worksheets/sheet2.xml', text => text.replace('r="B2"', 'r="N2"')),
      () => xml('xl/worksheets/sheet2.xml', text => text.replace('r="B2"', 'r="B10001"')),
      () => raw(zip => zip.file('../outside.xml', '<x/>'))];
    for (const attack of attacks) await assert.rejects(review(await attack()), guards.WorkbookRejected);
  });
  await check('Raw and XML-encoded control characters cannot be silently normalized into accepted source', async () => {
    for (const value of ['\u007f', '\u0085', '&#127;'])
      await assert.rejects(review(await xml('xl/sharedStrings.xml', text => text.replace('Services', 'Ser' + value + 'vices'))), /control characters/);
  });
  await check('Dictionary, profile and content workbooks are not interchangeable; extra or renamed sheets reject', async () => {
    for (const schema of ['catalog', 'profile-choices', 'unknown']) await assert.rejects(guards.validateWorkbookArchive(new Uint8Array(baseline), schema));
    await assert.rejects(review(await mutate(book => book.getWorksheet('Content text').name = 'Profile choices')));
    await assert.rejects(review(await mutate(book => book.addWorksheet('Extra'))));
    await assert.rejects(review(await mutate(book => book.removeWorksheet('Content source'))));
  });
  await check('Headers, numbers, date cells and extra columns cannot masquerade as translations', async () => {
    await invalid(await mutate(book => book.getWorksheet('Content text').getCell('B1').value = 'Changed'));
    for (const value of [123, new Date('2026-10-07T00:00:00.000Z')]) await invalid(await mutate(book => book.getWorksheet('Content text').getCell('B2').value = value));
    await assert.rejects(review(await mutate(book => book.getWorksheet('Content text').getCell('N2').value = 'Extra')));
  });
  await check('English export is LTR and comments alone do not fill missing translations', async () => {
    const exported = await api.appContentWorkbookBytes(source, 'en-US'), book = new ExcelJS.Workbook(); await book.xlsx.load(exported.buffer);
    assert.equal(book.getWorksheet('Content text').getCell('B2').alignment.readingOrder, 'ltr');
    assert.equal((await review(Buffer.from(exported.buffer), source, 'en-US', exported.filename)).valid, true);
    assert.equal((await review(baseline, source, 'en-US')).valid, false);
    const result = await review(await mutate(book => rowFor(book, 1, 'title').getCell(3).value = 'Pending'));
    assert.equal(result.proposal.changes.length, 0); assert.equal(result.preview.missing.length, 7); assert.equal(result.comments.length, 1);
  });
  await check('Input snapshots and file bytes are captured before asynchronous validation', async () => {
    const input = fixture(), bytes = asArray(edited), pending = api.reviewAppContentWorkbook(input, bytes, exported.filename, 'ckb-IQ');
    input.blocks[0].title = 'MUTATED'; new Uint8Array(bytes).fill(0); assert.deepEqual(await pending, await review(edited));
    assert.equal(JSON.stringify(source), original);
  });
  await check('Empty and blank-only snapshots roundtrip without dropping records or inventing review text', async () => {
    for (const blocks of [[], [source.blocks[2]]]) {
      const input = { ...source, blocks }, result = await api.appContentWorkbookBytes(input, 'ckb-IQ');
      assert.equal(result.fields, 0);
      const checked = await review(Buffer.from(result.buffer), input); assert.equal(checked.valid, true);
      assert.deepEqual(checked.preview.blocks.map(row => row.source), blocks); assert.equal(checked.preview.approval, 'not-granted');
    }
  });
  await check('Invalid extensions and compressed file bounds fail before parsing', async () => {
    await assert.rejects(review(baseline, source, 'ckb-IQ', 'content.xls'));
    await assert.rejects(review(Buffer.alloc(21))); await assert.rejects(review(Buffer.alloc(5 * 1024 * 1024 + 1)));
  });
  await check('Oversized or private source and unsupported locale cannot be exported', async () => {
    await assert.rejects(api.appContentWorkbookBytes({ ...source, blocks: Array(2001).fill(block(1)) }, 'ckb-IQ'));
    const input = fixture(); input.blocks[0].metadata = { token: 'PRIVATE' };
    await assert.rejects(api.appContentWorkbookBytes(input, 'ckb-IQ')); await assert.rejects(api.appContentWorkbookBytes(source, 'ar'));
  });
  await check('Aggregate proposal bounds reject oversized edited files without accepting a partial result', async () => {
    const input = { ...source, blocks: Array.from({ length: 32 }, (_, i) => block(i, { body: 'Source body.' })) };
    const data = await api.appContentWorkbookBytes(input, 'ckb-IQ'), book = new ExcelJS.Workbook(); await book.xlsx.load(data.buffer);
    book.getWorksheet('Content text').eachRow((row, index) => { if (index > 1) row.getCell(2).value = 'x'.repeat(32767); });
    const result = await review(Buffer.from(await book.xlsx.writeBuffer()), input); assert.equal(result.valid, false);
    assert.ok(result.issues.some(issue => issue.field === 'Size')); assert.equal(result.proposal, null); assert.equal(result.preview, null);
  });
  await check('Issue lists are bounded without claiming omitted invalid rows were accepted', async () => {
    const input = { ...source, blocks: Array.from({ length: 60 }, (_, i) => block(i, { body: 'Source body.' })) };
    const data = await api.appContentWorkbookBytes(input, 'ckb-IQ'), book = new ExcelJS.Workbook(); await book.xlsx.load(data.buffer);
    book.getWorksheet('Content text').eachRow((row, index) => { if (index > 1) row.getCell(2).value = ' '; });
    const result = await review(Buffer.from(await book.xlsx.writeBuffer()), input); assert.equal(result.valid, false);
    assert.equal(result.issueCount, 180); assert.equal(result.issues.length, 100); assert.equal(result.proposal, null);
  });
  await check('A complete translation remains unapproved and preserves all original behavior and machine fields', async () => {
    const result = await review(await mutate(book => book.getWorksheet('Content text').eachRow((row, index) => {
      if (index > 1) row.getCell(2).value = sorani + ' ' + row.getCell(1).value;
    })));
    assert.equal(result.valid, true); assert.equal(result.preview.missing.length, 0); assert.equal(result.preview.runtimeReady, false);
    assert.equal(result.preview.activation, 'not-requested'); assert.equal(result.preview.approval, 'not-granted');
    assert.deepEqual(result.preview.blocks.map(row => row.source), source.blocks);
  });
  await check('Multiline text, quotes, XML escapes and literal underscore escape sequences survive without normalization', async () => {
    const input = fixture(); input.blocks[0].body = 'First line\r\nSecond line\n<plain> & "quoted" _x0041_ _x005F_x0041_';
    input.blocks[0].cta_target = '/path?query="quoted"&value=\\literal'; input.blocks[0].image_key = '_x0041_';
    const data = await api.appContentWorkbookBytes(input, 'ckb-IQ'), book = new ExcelJS.Workbook(); await book.xlsx.load(data.buffer);
    const value = sorani + '\r\n<plain> & "quoted" _x0041_';
    book.getWorksheet('Content text').getCell('B3').value = value;
    const unchanged = await review(Buffer.from(data.buffer), input);
    assert.equal(unchanged.valid, true, JSON.stringify(unchanged.issues));
    const archive = await JSZip.loadAsync(data.buffer), strings = await archive.file('xl/sharedStrings.xml').async('string');
    assert.ok(strings.includes('_x005F_x0041_')); assert.ok(strings.includes('_x000D_')); assert.ok(!strings.includes('\r'));
    // Simulate Excel's OOXML literal escaping independently of the production exporter.
    for (const sheet of book.worksheets) sheet.eachRow(row => row.eachCell(cell => {
      if (typeof cell.value === 'string') cell.value = cell.value.split('_').join('_x005F_').split('\r').join('_x000D_');
    }));
    const result = await review(Buffer.from(await book.xlsx.writeBuffer()), input);
    assert.equal(result.valid, true); assert.deepEqual(result.preview.blocks.map(row => row.source), input.blocks);
    assert.equal(result.preview.blocks[0].display.body.display, value);
  });
  await check('Aggregate translator comments cannot bypass the separate review-note size bound', async () => {
    const input = { ...source, blocks: Array.from({ length: 170 }, (_, i) => block(i, { body: 'Source body.' })) };
    const data = await api.appContentWorkbookBytes(input, 'ckb-IQ'), book = new ExcelJS.Workbook(); await book.xlsx.load(data.buffer);
    book.getWorksheet('Content text').eachRow((row, index) => { if (index > 1) row.getCell(3).value = 'x'.repeat(2000); });
    const result = await review(Buffer.from(await book.xlsx.writeBuffer()), input); assert.equal(result.valid, false);
    assert.ok(result.issues.some(issue => issue.field === 'Size')); assert.deepEqual(result.comments, []); assert.equal(result.proposal, null);
  });
  fs.writeFileSync(path.join(out, 'blank-ckb.xlsx'), baseline); fs.writeFileSync(path.join(out, 'proposal-ckb.xlsx'), edited);
  fs.writeFileSync(path.join(out, 'source-fixture.json'), original + '\n');
  const sources = ['apps/web/app/admin/appContentWorkbook.ts', 'apps/web/app/admin/appContentWorkbook.worker.ts',
    'apps/web/app/admin/languageWorkbook.ts', 'apps/web/app/admin/languageImport.ts', 'apps/web/app/admin/languageImportTypes.ts', 'packages/shared/src/appContentReview.ts']
    .map(file => ({ file, sha256: hash(fs.readFileSync(path.join(root, file))) }));
  const report = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'), checks, sources,
    scope: 'C02 local source-bound content XLSX/source-file handling. Synthetic fixtures only; no live database, actual Excel client, admin UI integration, approval or activation.' };
  fs.writeFileSync(path.join(out, 'workbook-results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ ok: report.ok, passed: checks.filter(row => row.status === 'PASS').length, total: checks.length, failures: checks.filter(row => row.status === 'FAIL') }));
  if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
