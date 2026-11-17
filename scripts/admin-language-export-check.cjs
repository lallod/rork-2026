const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { parse } = require('csv-parse/sync');
const ExcelJS = require('../apps/web/node_modules/exceljs');
const JSZip = require(require.resolve('jszip', { paths: [path.dirname(require.resolve('../apps/web/node_modules/exceljs'))] }));
const ts = require('typescript');
const generator = require('./admin-language-export-snapshot.cjs');
const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
const mapping = require('../apps/web/app/admin/language-export.generated.json');
const contents = Object.fromEntries(generator.inputs.map(file => [file, fs.readFileSync(file, 'utf8')]));
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const output = process.argv.length > 2 ? require('./admin-language-draft-package.cjs').outputPath(process.argv.slice(2))
  : path.resolve('docs/verification/c02-language-export-2026-10-04');
const checks = [];
function load(sourceCatalog = catalog, sourceMapping = mapping) {
  const imports = { exceljs: { default: ExcelJS }, './language-catalog.generated.json': { default: sourceCatalog }, './language-export.generated.json': { default: sourceMapping },
    './language-source.generated.json': { default: require('../apps/web/app/admin/language-source.generated.json') } };
  const rules = { exports: {} };
  const rulesCode = ts.transpileModule(fs.readFileSync('packages/shared/src/languageTemplateRules.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('module', 'exports', rulesCode)(rules, rules.exports);
  imports['../../../../packages/shared/src/languageTemplateRules'] = rules.exports;
  const local = name => {
    if (Object.hasOwn(imports, name)) return imports[name];
    assert.ok(['./languageWorkbook', './languageReviewMetadata', './languageTextRules'].includes(name), name);
    const source = fs.readFileSync(`apps/web/app/admin/${name.slice(2)}.ts`, 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', compiled)(local, module, module.exports);
    imports[name] = module.exports; return module.exports;
  };
  return local('./languageWorkbook');
}
async function check(name, fn) {
  try { await fn(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  fs.mkdirSync(output, { recursive: true });
  await check('Generated export identity is current', () => assert.deepEqual(generator.syncExportSnapshot(true), mapping));
  await check('Production startup never loads or writes source snapshots', async () => {
    const source = fs.readFileSync('apps/web/next.config.mjs', 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} }, calls = [];
    new Function('require', 'module', 'exports', 'process', compiled)(name => {
      if (name === 'node:path') return { default: path };
      if (name === '@sentry/nextjs') return { withSentryConfig: config => config };
      assert.ok(name.startsWith('../../scripts/admin-'));
      calls.push(`load:${name}`);
      return { default: { syncSnapshot: () => calls.push('snapshot'), syncExportSnapshot: () => calls.push('export'), syncSourceSnapshot: () => calls.push('source') } };
    }, module, module.exports, { env: {}, cwd: () => path.resolve('apps/web') });
    const config = await module.exports.default('phase-production-server');
    assert.equal(config.devIndicators, false); assert.deepEqual(calls, []);
    await module.exports.default('phase-production-build');
    assert.equal(calls.filter(call => call.startsWith('load:')).length, 4);
    assert.equal(calls.filter(call => call === 'snapshot').length, 2);
    assert.equal(calls.filter(call => call === 'export').length, 1);
    assert.equal(calls.filter(call => call === 'source').length, 1);
    assert.deepEqual(calls.filter(call => !call.startsWith('load:')), ['snapshot', 'snapshot', 'export', 'source']);
  });
  await check('Excel dependencies use the selected security fixes', () => {
    const overrides = JSON.parse(fs.readFileSync('package.json', 'utf8')).pnpm.overrides;
    assert.equal(overrides['exceljs>uuid'], '11.1.1');
    assert.equal(overrides['brace-expansion@1'], '1.1.21');
    assert.equal(overrides['brace-expansion@2'], '2.1.7');
    assert.equal(overrides['brace-expansion@3'], '3.0.9');
    assert.equal(overrides['brace-expansion@>=4'], '5.0.12');
    assert.equal(overrides['brace-expansion'], undefined, 'Do not force ESM-only majors into older CommonJS callers');
    const excelDirectory = path.dirname(require.resolve('../apps/web/node_modules/exceljs'));
    const uuid = require(require.resolve('uuid', { paths: [excelDirectory] }));
    assert.match(uuid.v4(), /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    const archiver = path.dirname(require.resolve('archiver', { paths: [excelDirectory] }));
    const globber = path.dirname(require.resolve('readdir-glob', { paths: [archiver] }));
    const minimatch = require(require.resolve('minimatch', { paths: [globber] }));
    assert.equal(minimatch('translations.xml', '*.{xml,json}'), true);
    assert.equal(minimatch('translations.exe', '*.{xml,json}'), false);
  });
  await check('Existing context IDs and source hashes are preserved', () => {
    const recorded = new Map(parse(contents[generator.inputs[0]], { columns: true, bom: true }).map(row => [row.context_id, row]));
    assert.equal(new Set(mapping.contexts.map(row => row.id)).size, mapping.contexts.length);
    for (const context of mapping.contexts) {
      const source = recorded.get(context.id); assert.ok(source);
      assert.equal(context.file, source.file); assert.equal(context.recordedSourceHash, sha(source.source_text));
      const text = catalog.rows.find(row => row.id === context.runtimeId); assert.ok(text);
      assert.equal(text.source.replace(/\s+/g, ' ').trim(), source.source_text.replace(/\s+/g, ' ').trim());
      assert.notEqual(source.final_disposition, 'exclude'); assert.ok(!source.surface.startsWith('legacy'));
      assert.ok(!/synthetic|seed|fixture|localProfiles|localCurrentUser|\/lib\/i18n\//i.test(context.file));
    }
  });
  await check('Every dictionary entry remains even without a context', () => {
    const ids = new Set(mapping.contexts.map(row => row.runtimeId));
    assert.equal(mapping.counts.withoutContext, catalog.rows.filter(row => !ids.has(row.id)).length);
    assert.equal(mapping.counts.dictionary, catalog.rows.length);
  });
  await check('Recorded dynamic sources retained separately with stable identity', () => {
    const expected = parse(contents[generator.inputs[1]], { columns: true, bom: true }).filter(row => row.status === 'dynamic-runtime');
    assert.equal(mapping.dynamic.length, expected.length);
    for (const row of mapping.dynamic) { assert.equal(row.id, `dynamic.${sha(row.source)}`); assert.equal(row.status, 'code-driven-template-adapter-required'); }
  });
  await check('Only explicit native/store/push and captured email fields are resource values', () => {
    assert.equal(mapping.resources.filter(row => !row.key.startsWith('email.')).length, 14);
    assert.equal(mapping.resources.filter(row => row.key.startsWith('email.') && !row.key.endsWith('.subject-candidate')).length, 48);
    assert.equal(mapping.resources.filter(row => row.key.endsWith('.subject-candidate')).length, 5);
    assert.ok(mapping.resources.every(row => /^(native|store|push|email)\./.test(row.key)));
    assert.ok(!mapping.resources.some(row => /supportEmail|inviteCode|sku|bundleIdentifier/.test(row.key)));
    assert.ok(mapping.fields.every(row => Object.keys(row).sort().join() === 'column,disposition,reason,table,type'));
  });
  await check('Source CSV errors fail closed', () => {
    assert.throws(() => generator.csv('a,a\n1,2\n', ['a']));
    assert.throws(() => generator.csv('a,b\n"unfinished', ['a']));
    assert.throws(() => generator.csv('a,b\n1,2,3\n', ['a']));
    assert.throws(() => generator.csv('a,b\n', ['a']));
  });
  await check('Missing source or duplicate existing context ID is rejected', () => {
    assert.throws(() => generator.createExportSnapshot(catalog, { ...contents, [generator.inputs[0]]: undefined }));
    const all = contents[generator.inputs[0]], firstRow = all.split('\n')[1];
    assert.throws(() => generator.createExportSnapshot(catalog, { ...contents, [generator.inputs[0]]: `${all.trim()}\n${firstRow}\n` }));
  });
  await check('CRLF does not change export identity', () => {
    const windows = Object.fromEntries(generator.inputs.map(file => [file, contents[file].replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n')]));
    assert.equal(generator.createExportSnapshot(catalog, windows).sourceHash, mapping.sourceHash);
  });
  const api = load();
  await check('Unsupported locale or mismatched runtime identity cannot export', async () => {
    await assert.rejects(api.createLanguageWorkbook('../evil'));
    await assert.rejects(load(catalog, { ...mapping, catalogHash: 'wrong' }).createLanguageWorkbook('ckb'));
  });
  await check('XML controls, oversized text and invalid Unicode are rejected', () => {
    for (const text of ['x\0x', '\u0001', '\uffff', '\ud800', '\udc00', 'x'.repeat(32768)]) assert.throws(() => api.cellText(text));
    assert.equal(api.cellText('text\n\tline'), 'text\n\tline'); assert.equal(api.cellText('\ud83d\ude00'), '\ud83d\ude00');
  });
  for (const locale of ['ckb', 'en']) await check(`Real ${locale} XLSX round-trip preserves all rows, strings and edit boundaries`, async () => {
    const { buffer, filename } = await api.languageWorkbookBytes(locale);
    const bytes = Buffer.from(buffer);
    assert.equal(bytes.subarray(0, 2).toString(), 'PK'); assert.ok(bytes.length < 25 * 1024 * 1024);
    if (locale === 'ckb') fs.writeFileSync(path.join(output, filename), bytes);
    const read = new ExcelJS.Workbook(); await read.xlsx.load(bytes);
    assert.deepEqual(read.worksheets.map(sheet => sheet.name), Array.from(api.SHEETS));
    const translations = read.getWorksheet('Translations'); assert.equal(translations.rowCount, catalog.rows.length + 1);
    for (const [index, expected] of catalog.rows.entries()) {
      const row = translations.getRow(index + 2);
      assert.equal(row.getCell(1).value, expected.source);
      assert.equal(row.getCell(2).value, locale === 'ckb' ? expected.translation : expected.source);
      assert.equal(row.getCell(3).value, null, 'Translator comments start as genuinely empty cells');
      assert.equal(row.getCell(4).value, expected.id); assert.equal(row.getCell(5).value, expected.sourceHash);
      assert.equal(row.getCell(2).protection.locked, false); assert.equal(row.getCell(3).protection.locked, false);
      assert.notEqual(row.getCell(1).protection?.locked, false); assert.notEqual(row.getCell(4).protection?.locked, false);
      assert.equal(row.getCell(2).alignment.readingOrder, locale === 'ckb' ? 'rtl' : 'ltr');
    }
    assert.notEqual(translations.getCell('B1').protection?.locked, false);
    assert.equal(read.getWorksheet('Contexts').rowCount, mapping.contexts.length + 1);
    assert.equal(read.getWorksheet('Dynamic review').rowCount, mapping.dynamic.length + 1);
    const sourceEvidence = require('../apps/web/app/admin/language-source.generated.json');
    for (const [index, source] of mapping.dynamic.entries()) {
      const row = read.getWorksheet('Dynamic review').getRow(index + 2);
      const correction = sourceEvidence.corrections.find(value => value.entryId === source.id);
      assert.equal(row.getCell(1).value, source.source); assert.equal(row.getCell(4).value, source.id);
      assert.equal(row.getCell(10).value, correction?.currentSource || null);
      assert.equal(row.getCell(11).value, correction?.id || null);
      assert.notEqual(row.getCell(10).protection?.locked, false); assert.notEqual(row.getCell(11).protection?.locked, false);
    }
    assert.equal(read.getWorksheet('Resources').rowCount, mapping.resources.length + 1);
    assert.equal(read.getWorksheet('Glossary').rowCount, mapping.glossary.length + 1);
    assert.equal(read.getWorksheet('Field register').rowCount, mapping.fields.length + 1);
    const evidence = require('../apps/web/app/admin/language-source.generated.json');
    const current = read.getWorksheet('Current sources');
    assert.equal(current.rowCount, evidence.counts.occurrences + evidence.counts.dynamicOccurrences + 1);
    const currentRows = new Map(current.getRows(2, current.rowCount - 1).map(row => [row.getCell(1).value, row]));
    for (const occurrence of evidence.occurrences) {
      const row = currentRows.get(occurrence.id);
      assert.ok(row); assert.equal(row.getCell(2).value, occurrence.runtimeId);
      assert.equal(row.getCell(3).value, occurrence.file); assert.equal(row.getCell(4).value, `${occurrence.line}:${occurrence.column}`);
      assert.equal(row.getCell(5).value, `${occurrence.kind}; ${occurrence.match}${occurrence.jsonPointer !== undefined ? `; JSON field ${occurrence.jsonPointer}` : ''}`);
      for (let column = 1; column <= current.columnCount; column++) assert.notEqual(row.getCell(column).protection?.locked, false);
    }
    for (let index = 0; index < evidence.dynamicOccurrences.length; index++) {
      // Workbook groups occurrences by catalog entry, so validate by stable ID rather than position.
      const occurrence = evidence.dynamicOccurrences[index];
      const row = currentRows.get(occurrence.id);
      assert.ok(row); assert.equal(row.getCell(2).value, occurrence.entryId);
      assert.equal(row.getCell(3).value, occurrence.file); assert.equal(row.getCell(4).value, `${occurrence.line}:${occurrence.column}`);
      assert.notEqual(row.getCell(6).protection?.locked, false);
    }
    assert.equal(read.getWorksheet('Guide').getCell('B2').value, 'kurdlove.translation-review.v3');
    for (const sheet of read.worksheets) {
      assert.equal(sheet.state, 'visible'); assert.equal(sheet.views[0].ySplit, 1); assert.ok(sheet.autoFilter);
      sheet.eachRow(row => { assert.ok(row.height < 409, `No row reaches Excel's height limit: ${sheet.name}:${row.number}`); row.eachCell(cell => assert.equal(typeof cell.value, 'string')); });
    }
    const zip = await JSZip.loadAsync(bytes);
    for (const name of Object.keys(zip.files)) {
      assert.ok(!/vbaProject|externalLinks|embeddings|comments|connections/i.test(name));
      if (/\.xml$|\.rels$/.test(name)) {
        const xml = await zip.file(name).async('string');
        assert.ok(!/<f(?:\s|>)/.test(xml), `No formulas in ${name}`);
        assert.ok(!/TargetMode="External"/.test(xml));
      }
    }
    const sheetXml = await zip.file('xl/worksheets/sheet2.xml').async('string');
    assert.match(sheetXml, /<sheetProtection /); assert.ok(!sheetXml.includes('password='));
  });
  await check('Formula-like text remains an exact string, not an executable cell', async () => {
    const probes = ['=HYPERLINK("https://example.invalid","fixture")', '+SUM(1,2)', '-1+2', '@SUM(A1)', "'literal", '<script>fixture</script>'];
    const modified = { ...catalog, rows: catalog.rows.map((row, index) => index < probes.length ? { ...row, source: probes[index], translation: probes[index] } : row) };
    const { buffer } = await load(modified).languageWorkbookBytes('ckb');
    const read = new ExcelJS.Workbook(); await read.xlsx.load(Buffer.from(buffer));
    probes.forEach((source, index) => { const cell = read.getWorksheet('Translations').getCell(index + 2, 2); assert.equal(cell.value, source); assert.equal(cell.type, ExcelJS.ValueType.String); });
  });
  await check('Export lifecycle has cancellation, timeout, unmount cleanup and no backend writes', () => {
    const ui = fs.readFileSync('apps/web/app/admin/LanguageExport.tsx', 'utf8');
    assert.ok(ui.includes('workerRef.current !== worker') && ui.includes('terminate()') && ui.includes('60000'));
    assert.ok(ui.includes('URL.revokeObjectURL') && ui.includes('Cancel workbook export'));
    assert.ok(!/fetch\(|\.rpc\(|\.from\(|localStorage/.test(ui));
    assert.ok(fs.readFileSync('apps/web/app/admin/LanguageCenter.tsx', 'utf8').includes('<LanguageExport key={locale}'));
  });
  const report = { status: checks.every(check => check.status === 'PASS') ? 'PASS' : 'FAIL', count: checks.length, counts: mapping.counts, checks };
  fs.writeFileSync(path.join(output, 'export-results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
