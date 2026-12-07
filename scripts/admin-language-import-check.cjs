const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
const ExcelJS = require('../apps/web/node_modules/exceljs');
const zipjs = require('../apps/web/node_modules/@zip.js/zip.js');
const JSZip = require(require.resolve('jszip', { paths: [path.dirname(require.resolve('../apps/web/node_modules/exceljs'))] }));
const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
const output = process.argv.length > 2 ? require('./admin-language-draft-package.cjs').outputPath(process.argv.slice(2))
  : path.resolve('docs/verification/c02-language-import-preview-2026-10-04');
const cache = new Map();
function load(name) {
  if (cache.has(name)) return cache.get(name);
  const modules = { exceljs: { default: ExcelJS }, '@zip.js/zip.js': zipjs, saxes: require('../apps/web/node_modules/saxes') };
  if (modules[name]) return modules[name];
  if (/^\.\/language-(catalog|export|source)\.generated\.json$/.test(name)) return { default: require(`../apps/web/app/admin/${name.slice(2)}`) };
  const sharedFiles = { '../../../../packages/shared/src/languageTemplateRules': 'packages/shared/src/languageTemplateRules.ts',
    './languageTemplateRules': 'packages/shared/src/languageTemplateRules.ts',
    '../../../../packages/shared/src/providerEmailText': 'packages/shared/src/providerEmailText.ts' };
  const shared = sharedFiles[name];
  assert.ok(shared || ['./languageImport', './languageImportTypes', './languageWorkbook', './languageReviewMetadata', './languageTextRules'].includes(name), name);
  const source = fs.readFileSync(shared || `apps/web/app/admin/${name.slice(2)}.ts`, 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(load, module, module.exports);
  cache.set(name, module.exports); return module.exports;
}
async function main() {
  fs.mkdirSync(output, { recursive: true });
  const checks = [], api = load('./languageImport'), writer = load('./languageWorkbook');
  const baseline = Buffer.from((await writer.languageWorkbookBytes('ckb')).buffer);
  const asArray = bytes => new Uint8Array(bytes).buffer;
  const review = (bytes, locale = 'ckb', name = 'translations.xlsx') => api.reviewLanguageWorkbook(asArray(bytes), name, locale);
  const mutate = async fn => { const book = new ExcelJS.Workbook(); await book.xlsx.load(baseline); await fn(book); return Buffer.from(await book.xlsx.writeBuffer()); };
  const raw = async fn => { const zip = await JSZip.loadAsync(baseline); await fn(zip); return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }); };
  const xml = async (name, transform) => raw(async zip => zip.file(name, transform(await zip.file(name).async('string'))));
  const rejected = async bytes => { await assert.rejects(review(bytes), api.WorkbookRejected); };
  async function check(name, fn) { try { await fn(); checks.push({ name, status: 'PASS' }); } catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); } }
  await check('Unchanged Sorani export passes with zero proposals', async () => {
    const result = await review(baseline); assert.equal(result.valid, true); assert.equal(result.changes.length, 0); assert.match(result.fingerprint, /^[a-f0-9]{64}$/);
  });
  assert.equal(checks[0].status, 'PASS', checks[0].detail);
  const excelWebMetadata = '<extLst><ext uri="{140A7094-0E35-4892-8432-C4D2E57EDEB5}" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main">' +
    '<x15:workbookPr chartTrackingRefBase="1"/></ext><ext uri="{B58B0392-4F1F-4190-BB64-5DF3571DCE5F}" xmlns:xcalcf="http://schemas.microsoft.com/office/spreadsheetml/2018/calcfeatures">' +
    '<xcalcf:calcFeatures><xcalcf:feature name="microsoft.com:RD"/><xcalcf:feature name="microsoft.com:Single"/>' +
    '<xcalcf:feature name="microsoft.com:FV"/><xcalcf:feature name="microsoft.com:CNMTM"/><xcalcf:feature name="microsoft.com:LET_WF"/>' +
    '<xcalcf:feature name="microsoft.com:LAMBDA_WF"/><xcalcf:feature name="microsoft.com:ARRAYTEXT_WF"/></xcalcf:calcFeatures></ext></extLst>';
  const withExcelMetadata = value => xml('xl/workbook.xml', text => text.replace('</workbook>', value + '</workbook>'));
  await check('Excel web passive workbook metadata preserves the exact current proposal', async () => {
    const saved = await review(await withExcelMetadata(excelWebMetadata));
    assert.deepEqual(saved, await review(baseline));
  });
  await check('Extension namespace prefixes are irrelevant but namespace identities are exact', async () => {
    const renamed = excelWebMetadata.replaceAll('x15:', 'props:').replaceAll('xmlns:x15=', 'xmlns:props=')
      .replaceAll('xcalcf:', 'engine:').replaceAll('xmlns:xcalcf=', 'xmlns:engine=');
    await api.validateWorkbookArchive(new Uint8Array(await withExcelMetadata(renamed)));
    await rejected(await withExcelMetadata(excelWebMetadata.replace('2018/calcfeatures', '2018/unsupported')));
  });
  await check('Workbook extensions cannot introduce unknown IDs, attributes, payloads or nested nodes', async () => {
    for (const changed of [
      excelWebMetadata.replace('{140A7094-0E35-4892-8432-C4D2E57EDEB5}', '{00000000-0000-0000-0000-000000000000}'),
      excelWebMetadata.replace('chartTrackingRefBase="1"', 'chartTrackingRefBase="wrong"'),
      excelWebMetadata.replace('chartTrackingRefBase="1"', 'chartTrackingRefBase="1" extra="payload"'),
      excelWebMetadata.replace('<x15:workbookPr chartTrackingRefBase="1"/>', '<x15:workbookPr chartTrackingRefBase="1"><extra/></x15:workbookPr>'),
      excelWebMetadata.replace('<xcalcf:calcFeatures>', '<xcalcf:calcFeatures>payload'),
      excelWebMetadata.replace('<xcalcf:calcFeatures>', '<xcalcf:calcFeatures><unknown/>'),
      excelWebMetadata.replace('name="microsoft.com:RD"', 'name="https://example.invalid"'),
      excelWebMetadata.replace('name="microsoft.com:RD"', 'name="microsoft.com:RD" extra="payload"'),
      excelWebMetadata.replace('<xcalcf:feature name="microsoft.com:RD"/>', '<xcalcf:feature name="microsoft.com:RD"><extra/></xcalcf:feature>'),
    ]) await rejected(await withExcelMetadata(changed));
  });
  await check('Workbook extension duplicates, missing roots and excess features fail closed', async () => {
    for (const changed of [
      excelWebMetadata.replace('name="microsoft.com:Single"', 'name="microsoft.com:RD"'),
      excelWebMetadata.replace('<x15:workbookPr chartTrackingRefBase="1"/>', ''),
      excelWebMetadata.replace('<x15:workbookPr chartTrackingRefBase="1"/>', '<x15:workbookPr/><x15:workbookPr/>'),
      excelWebMetadata.replace(/<xcalcf:feature[^>]+\/>/g, ''),
      excelWebMetadata.replace('<xcalcf:calcFeatures>', '<xcalcf:calcFeatures>' + Array.from({ length: 33 }, (_, i) => `<xcalcf:feature name="engine:${i}"/>`).join('')),
    ]) await rejected(await withExcelMetadata(changed));
  });
  await check('Workbook extension allowance does not allow formulas, relationships or worksheet extensions', async () => {
    await rejected(await withExcelMetadata(excelWebMetadata.replace('<xcalcf:calcFeatures>', '<xcalcf:calcFeatures><f>1+1</f>')));
    await rejected(await withExcelMetadata(excelWebMetadata.replace('<xcalcf:calcFeatures>', '<xcalcf:calcFeatures><externalReference/>')));
    await rejected(await xml('xl/worksheets/sheet2.xml', text => text.replace('</worksheet>', excelWebMetadata + '</worksheet>')));
    await rejected(await xml('xl/workbook.xml', text => text.replace('</workbook>', '<holder>' + excelWebMetadata + '</holder></workbook>')));
  });
  await check('Previously exported v2 workbooks are rejected instead of inheriting v3 rules', async () => {
    await rejected(fs.readFileSync('docs/verification/c02-language-source-reconciliation-2026-10-06/export/kurdlove-language-ckb-c709fafd0dd8.xlsx'));
  });
  await check('Protected current-source, critical-review, plural and length metadata cannot be changed', async () => {
    for (const [sheet, cell] of [['Current sources', 'F2'], ['Current sources', 'G2'], ['Translations', 'I2'], ['Translations', 'J2'], ['Translations', 'L2']]) {
      const result = await review(await mutate(book => { book.getWorksheet(sheet).getCell(cell).value = 'Bypass'; }));
      assert.equal(result.valid, false); assert.equal(result.fingerprint, '');
    }
  });
  await check('Dynamic source proof is protected and cannot be relabeled as an executable runtime entry', async () => {
    for (const [column, value] of [[2, catalog.rows[0].id], [3, 'supabase/other.ts'], [4, '1:1'], [5, 'literal-value; exact'], [6, '0'.repeat(64)]]) {
      const result = await review(await mutate(book => {
        const sheet = book.getWorksheet('Current sources');
        const row = sheet.getRows(2, sheet.rowCount - 1).find(row => String(row.getCell(2).value).startsWith('dynamic.'));
        assert.ok(row); row.getCell(column).value = value;
      }));
      assert.equal(result.valid, false); assert.equal(result.fingerprint, '');
    }
  });
  await check('Omitting newly required dynamic proof invalidates an otherwise unchanged v3 workbook', async () => {
    const result = await review(await mutate(book => {
      const sheet = book.getWorksheet('Current sources');
      const row = sheet.getRows(2, sheet.rowCount - 1).find(row => String(row.getCell(2).value).startsWith('dynamic.'));
      assert.ok(row); sheet.spliceRows(row.number, 1);
    }));
    assert.equal(result.valid, false); assert.equal(result.fingerprint, '');
  });
  await check('JSON field proof cannot be redirected, relabeled as code or removed from a workbook', async () => {
    for (const value of ['json-string-value; exact; JSON field /wrong/field', 'literal-value; exact', null]) {
      const result = await review(await mutate(book => {
        const sheet = book.getWorksheet('Current sources');
        const row = sheet.getRows(2, sheet.rowCount - 1).find(row => String(row.getCell(5).value).startsWith('json-string-value;'));
        assert.ok(row);
        if (value === null) sheet.spliceRows(row.number, 1); else row.getCell(5).value = value;
      }));
      assert.equal(result.valid, false); assert.equal(result.fingerprint, '');
    }
  });
  await check('Documented correction columns are protected and cannot rewrite the recorded identity', async () => {
    const correction = require('../apps/web/app/admin/language-source.generated.json').corrections[0];
    for (const [column, value] of [[1, correction.currentSource], [10, 'Changed expression'], [11, '0'.repeat(64)]]) {
      const result = await review(await mutate(book => {
        const sheet = book.getWorksheet('Dynamic review');
        const row = sheet.getRows(2, sheet.rowCount - 1).find(row => row.getCell(4).value === correction.entryId);
        assert.ok(row); row.getCell(column).value = value;
      }));
      assert.equal(result.valid, false); assert.equal(result.fingerprint, '');
    }
  });
  await check('Documented resource length limits enforce bytes separately from UTF-16 units', async () => {
    const sources = require('../apps/web/app/admin/language-export.generated.json').resources;
    const keywords = sources.findIndex(row => row.key === 'store.apple.keywords') + 2;
    const name = sources.findIndex(row => row.key === 'store.apple.name') + 2;
    for (const [row, value, valid] of [[keywords, '\u0626'.repeat(50), true], [keywords, '\u0626'.repeat(51), false],
      [name, '\ud83d\udc9a'.repeat(15), true], [name, '\ud83d\udc9a'.repeat(16), false]]) {
      const result = await review(await mutate(book => { book.getWorksheet('Resources').getCell(row, 2).value = value; }));
      assert.equal(result.valid, valid); if (!valid) assert.ok(result.issues.some(issue => issue.message.includes('documented')));
    }
  });
  await check('Unchanged English export passes', async () => {
    const result = await review(Buffer.from((await writer.languageWorkbookBytes('en')).buffer), 'en'); assert.equal(result.valid, true); assert.equal(result.changes.length, 0);
  });
  const first = catalog.rows.findIndex(row => row.parameters.length === 0) + 2;
  const proposal = await mutate(book => {
    const sheet = book.getWorksheet('Translations');
    for (let i = 0; i < 24; i++) sheet.getCell(i + 2, 3).value = `Reviewer comment ${i + 1}`;
    sheet.getCell(first, 2).value = '\u0633\u06b5\u0627\u0648';
    book.getWorksheet('Dynamic review').getCell('B2').value = 'Review only';
    book.getWorksheet('Resources').getCell('C2').value = 'Needs native/store review';
  });
  fs.writeFileSync(path.join(output, 'fixture-proposal.xlsx'), proposal);
  await check('Translations, comments and review resources produce exact cell diff', async () => {
    const result = await review(proposal); assert.equal(result.valid, true, JSON.stringify(result.issues));
    assert.equal(result.changes.length, 27); assert.equal(result.changes.filter(change => change.reviewOnly).length, 2);
    assert.equal(result.changes.find(change => change.field === 'Translation').before, catalog.rows[first - 2].translation);
  });
  await check('Row reordering preserves deterministic proposal identity', async () => {
    const book = new ExcelJS.Workbook(); await book.xlsx.load(proposal);
    const sheet = book.getWorksheet('Translations'), a = sheet.getRow(2).values, b = sheet.getRow(3).values;
    sheet.getRow(2).values = b; sheet.getRow(3).values = a;
    const reordered = await review(Buffer.from(await book.xlsx.writeBuffer()));
    assert.equal(reordered.valid, true); assert.equal(reordered.fingerprint, (await review(proposal)).fingerprint);
  });
  await check('Literal formula-like text and HTML are data, not formulas', async () => {
    const bytes = await mutate(book => { ['=HYPERLINK("https://example.invalid","x")', '+SUM(1,2)', '-1+2', '@SUM(A1)', '<script>alert(1)</script>'].forEach((value, i) => { book.getWorksheet('Translations').getCell(i + 2, 3).value = value; }); });
    const result = await review(bytes); assert.equal(result.valid, true); assert.equal(result.changes.length, 5);
    fs.writeFileSync(path.join(output, 'fixture-literal.xlsx'), bytes);
  });
  await check('Rich text is flattened as text only', async () => {
    const result = await review(await mutate(book => { book.getWorksheet('Translations').getCell('C2').value = { richText: [{ text: 'Review ', font: { bold: true } }, { text: 'comment' }] }; }));
    assert.equal(result.valid, true); assert.equal(result.changes[0].after, 'Review comment');
  });
  await check('Extension, signature, size and selected locale are enforced', async () => {
    await assert.rejects(review(baseline, 'ckb', 'bad.xlsm')); await rejected(Buffer.from('not excel'));
    await rejected(Buffer.alloc(5 * 1024 * 1024 + 1));
    assert.equal((await review(baseline, 'en')).valid, false);
  });
  for (const [name, edit] of [
    ['Original source', book => { book.getWorksheet('Translations').getCell('A2').value = 'Changed source'; }],
    ['Source hash', book => { book.getWorksheet('Translations').getCell('E2').value = 'stale'; }],
    ['Export hash', book => { book.getWorksheet('Guide').getCell('B10').value = 'stale'; }],
    ['Locale metadata', book => { book.getWorksheet('Translations').getCell('F2').value = 'ar'; }],
    ['Reference metadata', book => { book.getWorksheet('Contexts').getCell('C2').value = 'changed'; }],
    ['Duplicate identity', book => { book.getWorksheet('Translations').getRow(3).values = book.getWorksheet('Translations').getRow(2).values; }],
    ['Unknown identity', book => { book.getWorksheet('Translations').getCell('D2').value = 'runtime.unknown'; }],
    ['Deleted row', book => { book.getWorksheet('Translations').spliceRows(2, 1); }],
    ['Extra column', book => { book.getWorksheet('Translations').getCell('M1').value = 'unexpected'; }],
    ['Empty translation', book => { book.getWorksheet('Translations').getCell(first, 2).value = ''; }],
    ['Comment length', book => { book.getWorksheet('Translations').getCell('C2').value = 'x'.repeat(2001); }],
    ['XML-encoded controls', book => { book.getWorksheet('Translations').getCell('C2').value = 'bad_x0000_text'; }],
    ['Numeric cells', book => { book.getWorksheet('Translations').getCell('C2').value = 123; }],
  ]) await check(`${name} changes are rejected with row evidence`, async () => {
    const bytes = await mutate(edit), result = await review(bytes); assert.equal(result.valid, false); assert.ok(result.issues.length); assert.equal(result.fingerprint, '');
    if (name === 'Source hash') fs.writeFileSync(path.join(output, 'fixture-stale.xlsx'), bytes);
  });
  await check('Named parameter loss, rename, brace syntax and duplication are rejected', async () => {
    const index = catalog.rows.findIndex(row => row.parameters.length > 0), source = catalog.rows[index].source;
    for (const value of ['No parameter', source.replace(/\{\{?[A-Za-z0-9_]+\}?\}/, '{wrong}'), `${source} ${source.match(/\{\{?[A-Za-z0-9_]+\}?\}/)[0]}`]) {
      const result = await review(await mutate(book => { book.getWorksheet('Translations').getCell(index + 2, 2).value = value; }));
      assert.equal(result.valid, false); assert.ok(result.issues.some(issue => issue.message.includes('parameter')));
    }
  });
  await check('Malformed braces and unsupported plural syntax cannot pass by matching valid substrings', async () => {
    const index = catalog.rows.findIndex(row => row.source === 'You passed on {{name}}');
    assert.ok(index >= 0);
    for (const value of ['{{{name}}}', '{{name}} {', '{{name}} }', '{{name}} {count, plural, one {item} other {items}}', '{{name}} {user.name}', '{{name}} {{other name}}']) {
      const result = await review(await mutate(book => { book.getWorksheet('Translations').getCell(index + 2, 2).value = value; }));
      assert.equal(result.valid, false, value); assert.equal(result.fingerprint, '');
      assert.ok(result.issues.some(issue => issue.row === index + 2 && issue.field === 'Translation'));
    }
  });
  await check('Unsupported expressions cannot be introduced into a plain dictionary row', async () => {
    const result = await review(await mutate(book => { book.getWorksheet('Translations').getCell(first, 2).value = '{count, plural, one {item} other {items}}'; }));
    assert.equal(result.valid, false); assert.equal(result.fingerprint, '');
  });
  await check('Version-one exports are rejected without changing dictionary identities', async () => {
    const result = await review(await mutate(book => { book.getWorksheet('Guide').getCell('B2').value = 'kurdlove.translation-review.v1'; }));
    assert.equal(result.valid, false); assert.equal(result.fingerprint, '');
    assert.ok(result.issues.some(issue => issue.sheet === 'Guide'));
  });
  for (const [name, edit] of [
    ['Formula cell', book => { book.getWorksheet('Translations').getCell('C2').value = { formula: '1+1', result: 2 }; }],
    ['External hyperlink', book => { book.getWorksheet('Translations').getCell('C2').value = { text: 'click', hyperlink: 'https://example.invalid' }; }],
    ['Hidden sheet', book => { book.getWorksheet('Translations').state = 'veryHidden'; }],
    ['Hidden row', book => { book.getWorksheet('Translations').getRow(2).hidden = true; }],
    ['Hidden column', book => { book.getWorksheet('Translations').getColumn(2).hidden = true; }],
    ['Merged cells', book => { book.getWorksheet('Translations').mergeCells('B2:C2'); }],
    ['Extra sheet', book => { book.addWorksheet('Extra'); }],
    ['Oversized cell', book => { book.getWorksheet('Translations').getCell('C2').value = 'x'.repeat(32768); }],
  ]) await check(`${name} is rejected before workbook preview`, async () => rejected(await mutate(edit)));
  await check('DTD and XML processing instructions are rejected', async () => {
    await rejected(await xml('xl/workbook.xml', text => text.replace('<workbook ', '<!DOCTYPE workbook [<!ENTITY test SYSTEM "file:///private">]><workbook ')));
    await rejected(await xml('xl/workbook.xml', text => text.replace('<workbook ', '<?test x?><workbook ')));
  });
  await check('Invalid XML and UTF-8 fail closed', async () => {
    await rejected(await xml('xl/workbook.xml', text => text.slice(0, -20)));
    await rejected(await raw(zip => zip.file('xl/workbook.xml', Buffer.from([0xff, 0xfe, 0xff]))));
  });
  await check('Macros, embedded objects, unknown parts and traversal are rejected', async () => {
    for (const name of ['xl/vbaProject.bin', 'xl/embeddings/object.bin', 'extra.xml', '../outside.xml']) await rejected(await raw(zip => zip.file(name, 'fixture')));
  });
  await check('Macro content type and external relationship are rejected', async () => {
    await rejected(await xml('[Content_Types].xml', text => text.replace('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml', 'application/vnd.ms-excel.sheet.macroEnabled.main+xml')));
    await rejected(await xml('_rels/.rels', text => text.replace('Target="xl/workbook.xml"', 'Target="https://example.invalid/workbook.xml" TargetMode="External"')));
  });
  await check('Duplicate cells and huge worksheet dimensions are rejected', async () => {
    await rejected(await xml('xl/worksheets/sheet2.xml', text => text.replace('r="B2"', 'r="A2"')));
    await rejected(await xml('xl/worksheets/sheet2.xml', text => text.replace(/<dimension ref="[^"]+"/, '<dimension ref="A1:XFD1048576"')));
    await rejected(await xml('xl/worksheets/sheet2.xml', text => text.replace('max="1"', 'max="1000000000"')));
    await rejected(await xml('xl/workbook.xml', text => text.replace('sheetId="1"', 'sheetId="1000000000"')));
  });
  await check('Encrypted and symlink ZIP entries are rejected', async () => {
    for (const options of [{ password: 'fixture-password', zipCrypto: true }, { unixMode: 0o120777 }]) {
      const writer = new zipjs.ZipWriter(new zipjs.Uint8ArrayWriter(), { useWebWorkers: false });
      await writer.add('xl/workbook.xml', new zipjs.TextReader('fixture'), options);
      await rejected(await writer.close());
    }
  });
  await check('Defined-name expressions cannot carry formulas', async () => {
    await rejected(await xml('xl/workbook.xml', text => text.replace(/(<definedName[^>]*>)[^<]+/, '$1HYPERLINK("https://example.invalid")')));
  });
  await check('Expanded-size limits stop highly compressed payloads', async () => {
    await rejected(await raw(zip => zip.file('xl/sharedStrings.xml', ' '.repeat(16 * 1024 * 1024 + 1))));
  });
  await check('Truncation, appended archives and duplicate ZIP filenames are rejected', async () => {
    await rejected(baseline.subarray(0, baseline.length - 10)); await rejected(Buffer.concat([baseline, Buffer.from('trailer')]));
    const writer = new zipjs.ZipWriter(new zipjs.Uint8ArrayWriter(), { useWebWorkers: false });
    await writer.add('xl/workbook.xml', new zipjs.TextReader('a'));
    const bytes = await writer.close();
    // Two central directory entries with one identical name, constructed from a known fixture.
    const eocd = bytes.length - 22, view = Buffer.from(bytes), size = view.readUInt32LE(eocd + 12), start = view.readUInt32LE(eocd + 16);
    const central = view.subarray(start, start + size), end = Buffer.from(view.subarray(eocd));
    end.writeUInt16LE(2, 8); end.writeUInt16LE(2, 10); end.writeUInt32LE(size * 2, 12);
    await rejected(Buffer.concat([view.subarray(0, eocd), central, end]));
  });
  await check('CRC mismatch is rejected', async () => {
    const bytes = await raw(zip => zip.file('docProps/app.xml', 'test'));
    const changed = Buffer.from(bytes), marker = Buffer.from('PK\x01\x02');
    const position = changed.indexOf(marker); assert.ok(position > 0); changed[position + 16] ^= 1;
    await rejected(changed);
  });
  await check('Issue output is bounded without accepting incomplete validation', async () => {
    const bytes = await mutate(book => { for (let row = 2; row < 202; row++) book.getWorksheet('Translations').getCell(row, 5).value = 'stale'; });
    const result = await review(bytes); assert.equal(result.valid, false); assert.equal(result.issueCount, 200); assert.equal(result.issues.length, 100);
  });
  await check('Review code never saves, activates, sends or persists submitted workbook data', () => {
    const files = ['languageImport.ts', 'languageImport.worker.ts', 'WorkbookReviewPanel.tsx'].map(name => fs.readFileSync(`apps/web/app/admin/${name}`, 'utf8')).join('\n');
    assert.ok(!/fetch\(|\.rpc\(|\.from\(['"]|localStorage|sessionStorage|indexedDB|dangerouslySetInnerHTML/.test(files));
    assert.match(files, /generation.current !== current/); assert.match(files, /terminate\(\)/); assert.match(files, /60000/);
  });
  const report = { status: checks.every(check => check.status === 'PASS') ? 'PASS' : 'FAIL', count: checks.length, checks };
  fs.writeFileSync(path.join(output, 'import-results.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
