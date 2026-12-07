const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const ts = require('typescript');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), cache = new Map();
function load(file) {
  file = path.resolve(root, file); assert.ok(file.startsWith(root + path.sep));
  if (!path.extname(file)) file += '.ts';
  if (cache.has(file)) return cache.get(file);
  if (file.endsWith('.json')) { const data = JSON.parse(fs.readFileSync(file, 'utf8')); cache.set(file, data); return data; }
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', code)(name => name.startsWith('.') ? load(path.resolve(path.dirname(file), name))
    : require(require.resolve(name, { paths: [path.join(root, 'apps/web')] })), module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : path.join(root, 'tmp/c02-store-resource-check');
  fs.mkdirSync(out, { recursive: true });
  const api = load('apps/web/app/admin/languageStoreResources.ts');
  const writer = load('apps/web/app/admin/languageWorkbook.ts'), importer = load('apps/web/app/admin/languageImport.ts');
  const mapping = load('apps/web/app/admin/language-export.generated.json'), catalog = load('apps/web/app/admin/language-catalog.generated.json');
  const metadata = load('docs/store-submission/store-metadata.json');
  const fields = mapping.resources.filter(row => row.key.startsWith('store.'));
  const originals = ['docs/store-submission/store-metadata.json', 'apps/web/app/admin/language-export.generated.json',
    'rork-2026-main/expo/app.json'].map(file => ({ file, sha256: hash(fs.readFileSync(path.join(root, file))) }));
  const checks = [], proposals = {}, results = {};
  const check = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); console.error(name, error.message); } };
  const rowNumber = key => mapping.resources.findIndex(row => row.key === key) + 2;
  for (const [label, locale, complete] of [['ckb-partial', 'ckb', false], ['ckb-complete', 'ckb', true], ['en', 'en', false]]) {
    await check(`Actual ${label} Excel export/edit/import produces only scoped store review material`, async () => {
      const { workbook } = await writer.createLanguageWorkbook(locale), sheet = workbook.getWorksheet('Resources');
      const targets = complete ? fields : fields.filter(row => row.key === 'store.apple.subtitle');
      for (const row of targets) sheet.getCell(rowNumber(row.key), 2).value = locale === 'en' ? row.source + '!' : '\u0626\u200c\u0626 ' + row.key.split('.').at(-1);
      sheet.getCell(rowNumber('store.apple.subtitle'), 3).value = 'PRIVATE_TRANSLATOR_COMMENT';
      workbook.getWorksheet('Translations').getCell(2, 2).value += ' test';
      const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
      const proposal = await importer.reviewLanguageWorkbook(new Uint8Array(bytes).buffer, 'translations.xlsx', locale);
      assert.equal(proposal.valid, true, JSON.stringify(proposal.issues));
      const result = await api.createStoreTextReview(proposal); proposals[label] = proposal; results[label] = result;
      assert.equal(result.manifest.resources.length, 8); assert.equal(result.manifest.excludedChanges, 2);
      assert.equal(result.manifest.proposalFingerprint, proposal.fingerprint);
      fs.writeFileSync(path.join(out, `${label}-manifest.json`), JSON.stringify(result.manifest, null, 2) + '\n');
    });
  }
  if (Object.keys(results).length === 3) {
    await check('Partial Sorani has seven explicit omissions, no empty files and no silent English substitution', () => {
      const result = results['ckb-partial']; assert.equal(result.manifest.completeness.present, 1);
      assert.equal(result.manifest.completeness.missing.length, 7); assert.equal(result.files.length, 9);
      assert.equal(result.manifest.resources.filter(row => row.file === null && row.origin === 'missing-translation').length, 7);
      assert.equal(result.files.filter(row => row.name.startsWith('review/')).length, 1);
      assert.ok(result.files.every(row => row.content.length > 0));
    });
    await check('All eight source strings and portal-field destinations remain exact and separately labeled', () => {
      for (const result of Object.values(results)) for (const field of api.STORE_FIELDS) {
        const source = fields.find(row => row.key === field.key), record = result.manifest.resources.find(row => row.key === field.key);
        assert.equal(result.files.find(row => row.name === `source/en-US/${field.store}/${field.field}.txt`).content, source.source);
        assert.equal(record.id, source.id); assert.equal(record.sourceHash, source.sourceHash);
        assert.equal(record.section, field.section); assert.equal(record.label, field.label);
      }
    });
    await check('Complete copy remains blocked for H07, language, safety, legal and portal acceptance', () => {
      for (const key of ['en', 'ckb-complete']) {
        const manifest = results[key].manifest; assert.equal(manifest.completeness.present, 8);
        assert.equal(manifest.publishReady, false); assert.equal(manifest.approval, 'not-granted');
        assert.equal(manifest.upload, 'not-requested'); assert.equal(manifest.publication, 'not-requested');
        assert.ok(manifest.requiredReview.includes('H07-payment-and-feature-claims'));
        assert.ok(manifest.requiredReview.includes('human-language-review'));
        assert.ok(manifest.requiredReview.includes('safety-and-legal-copy'));
      }
    });
    await check('Sorani never acquires an Arabic, Persian, English or unsupported provider locale', () => {
      const sorani = results['ckb-complete'].manifest;
      assert.deepEqual(sorani.portalLocale, { apple: null, google: null }); assert.equal(sorani.locale, 'ckb-IQ');
      assert.equal(sorani.localeStatus, 'not-listed-in-provider-documentation-review-only');
      assert.deepEqual(results.en.manifest.portalLocale, { apple: 'en-US', google: 'en-US' });
      assert.match(results.en.manifest.localeStatus, /not-portal-verified/);
      assert.equal(sorani.localeEvidence.checkedAt, '2026-10-07');
    });
    await check('ZIP roundtrip preserves every UTF-8 text byte, fixed path, count and checksum', async () => {
      const zip = await api.storeTextReviewZip(proposals['ckb-complete']);
      const { ZipReader, BlobReader, TextWriter } = require('../apps/web/node_modules/@zip.js/zip.js');
      const reader = new ZipReader(new BlobReader(zip.blob), { useWebWorkers: false });
      try {
        const entries = await reader.getEntries(), result = results['ckb-complete'];
        assert.equal(entries.length, 17); assert.ok(entries.every(row => !row.filename.includes('..') && !row.filename.startsWith('/')));
        for (const file of result.files) {
          assert.equal(await entries.find(row => row.filename === file.name).getData(new TextWriter()), file.content);
          const record = result.manifest.artifacts.find(row => row.name === file.name);
          assert.equal(record.bytes, Buffer.byteLength(file.content)); assert.equal(record.sha256, hash(file.content));
        }
        assert.deepEqual(JSON.parse(await entries.at(-1).getData(new TextWriter())), result.manifest);
        fs.writeFileSync(path.join(out, zip.filename), Buffer.from(await zip.blob.arrayBuffer()));
      } finally { await reader.close(); }
    });
    await check('Comments and unrelated metadata including injected test secrets never enter the review package', async () => {
      const previous = metadata.google.supportEmail;
      try {
        metadata.google.supportEmail = 'PRIVATE_CREDENTIAL_SENTINEL';
        const result = await api.createStoreTextReview(proposals.en);
        assert.doesNotMatch(JSON.stringify(result), /PRIVATE_TRANSLATOR_COMMENT|PRIVATE_CREDENTIAL_SENTINEL|SUPPORT_EMAIL|PUBLIC_ORIGIN|LEGAL_ENTITY|iosBundleId|androidPackage/);
      } finally { metadata.google.supportEmail = previous; }
    });
    await check('Each existing per-field limit passes at the boundary and rejects the next unit', async () => {
      const limits = load('apps/web/app/admin/languageTextRules.ts').RESOURCE_TEXT_LIMITS;
      for (const row of fields) {
        const value = structuredClone(proposals['ckb-complete']);
        const target = value.changes.find(change => change.id === row.id && change.field === 'Proposed translation');
        const limit = limits[row.key]; target.after = 'a'.repeat(limit.limit);
        const result = await api.createStoreTextReview(value);
        assert.equal(result.manifest.resources.find(item => item.id === row.id).used, limit.limit);
        target.after += 'a'; await assert.rejects(api.createStoreTextReview(value), /limit/);
      }
    });
    await check('Sorani keywords use UTF-8 bytes and emoji names use conservative UTF-16 units', async () => {
      const value = structuredClone(proposals['ckb-complete']);
      const keywords = value.changes.find(row => row.id === fields.find(row => row.key === 'store.apple.keywords').id && row.field === 'Proposed translation');
      keywords.after = '\u0626'.repeat(50); assert.equal((await api.createStoreTextReview(value)).manifest.resources.find(row => row.key === 'store.apple.keywords').used, 100);
      keywords.after += '\u0626'; await assert.rejects(api.createStoreTextReview(value), /limit/);
      keywords.after = 'keywords';
      const name = value.changes.find(row => row.id === fields.find(row => row.key === 'store.apple.name').id && row.field === 'Proposed translation');
      name.after = '\ud83d\udc9a'.repeat(15); await api.createStoreTextReview(value);
      name.after += '\ud83d\udc9a'; await assert.rejects(api.createStoreTextReview(value), /limit/);
    });
    await check('Malformed text, invalid review, mismatched identity and duplicate store proposals are rejected', async () => {
      const target = value => value.changes.find(row => row.sheet === 'Resources' && row.field === 'Proposed translation');
      for (const mutate of [value => value.valid = false, value => value.locale = '../ckb', value => value.locale = 'fr', value => value.issueCount = 1,
        value => value.issues.push({ message: 'invalid' }), value => value.fingerprint = '',
        value => value.changes.push({ ...target(value) }), value => target(value).before = 'stale', value => target(value).source = 'stale',
        value => target(value).reviewOnly = false, ...['', '  ', '\u0000', '\ud800', '\udc00', '\u007f'].map(text => value => target(value).after = text)]) {
        const value = structuredClone(proposals['ckb-complete']); mutate(value); await assert.rejects(api.createStoreTextReview(value));
      }
    });
    await check('Native, runtime, comment-only and unknown changes do not trigger a store export', async () => {
      for (const changes of [[], proposals['ckb-partial'].changes.filter(row => row.field === 'Translator comment'),
        proposals['ckb-partial'].changes.filter(row => row.sheet === 'Translations'),
        [{ ...proposals['ckb-partial'].changes.find(row => row.sheet === 'Resources'), id: mapping.resources[0].id }],
        [{ ...proposals['ckb-partial'].changes.find(row => row.sheet === 'Resources'), id: 'unknown' }]]) {
        const value = { ...proposals['ckb-partial'], changes }; assert.equal(api.hasStoreTextChanges(value), false);
        await assert.rejects(api.createStoreTextReview(value));
      }
    });
    await check('Changed store copy, resource status, duplicate mappings, wrong hash and app version block export', async () => {
      const original = metadata.apple.subtitle;
      try { metadata.apple.subtitle += ' drift'; await assert.rejects(api.createStoreTextReview(proposals.en)); } finally { metadata.apple.subtitle = original; }
      for (const key of ['sourceHash', 'id', 'file', 'status', 'delivery']) {
        const previous = fields[0][key];
        try { fields[0][key] = 'drift'; await assert.rejects(api.createStoreTextReview(proposals.en)); } finally { fields[0][key] = previous; }
      }
      mapping.resources.push({ ...fields[0] });
      try { await assert.rejects(api.createStoreTextReview(proposals.en)); } finally { mapping.resources.pop(); }
      const version = metadata.app.version;
      try { metadata.app.version = '99.0.0'; await assert.rejects(api.createStoreTextReview(proposals.en)); } finally { metadata.app.version = version; }
    });
    await check('All proposal data is captured before async hashing', async () => {
      const value = structuredClone(proposals['ckb-complete']), pending = api.createStoreTextReview(value);
      value.changes.find(row => row.field === 'Proposed translation').after = 'MUTATED'; value.fingerprint = '0'.repeat(64); value.locale = 'en';
      assert.deepEqual(await pending, results['ckb-complete']);
    });
    await check('Actual Excel reader rejects over-limit Sorani keywords before the export adapter', async () => {
      const { workbook } = await writer.createLanguageWorkbook('ckb');
      workbook.getWorksheet('Resources').getCell(rowNumber('store.apple.keywords'), 2).value = '\u0626'.repeat(51);
      const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
      const review = await importer.reviewLanguageWorkbook(new Uint8Array(bytes).buffer, 'translations.xlsx', 'ckb');
      assert.equal(review.valid, false); assert.ok(review.issues.some(row => /100 UTF-8 byte/.test(row.message)));
      await assert.rejects(api.createStoreTextReview(review));
    });
    await check('Line breaks, quotes, Sorani joins and literal markup remain plain unchanged text', async () => {
      const value = structuredClone(proposals['ckb-complete']);
      const row = value.changes.find(row => row.id === fields.find(row => row.key === 'store.apple.description').id && row.field === 'Proposed translation');
      row.after = '\u0626\u200c\u0626\n"quoted" \\ <script>not executed</script>\r\n';
      const result = await api.createStoreTextReview(value);
      assert.equal(result.files.find(row => row.name === 'review/ckb-IQ/apple/description.txt').content, row.after);
    });
  }
  await check('Original metadata, app config and resource catalog bytes remain untouched', () => {
    for (const original of originals) assert.equal(hash(fs.readFileSync(path.join(root, original.file))), original.sha256);
    assert.ok(mapping.resources.every(row => row.status === 'requires-review-not-active'));
    assert.equal(require('./master-scan-runner.cjs').stages.find(row => row.id === 'admin_language_store_resources').risk, 'local');
  });
  const report = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'), checks, originals,
    scope: 'Eight existing store resources: real Excel and ZIP processing with local proposals only. Fixture translations are not human-approved Sorani copy; no portal login, upload or publication.',
    sources: ['apps/web/app/admin/languageStoreResources.ts', 'apps/web/app/admin/StoreTextReview.tsx', 'apps/web/app/admin/WorkbookReviewPanel.tsx']
      .map(file => ({ file, sha256: hash(fs.readFileSync(path.join(root, file))) })) };
  fs.writeFileSync(path.join(out, 'store-resource-results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
