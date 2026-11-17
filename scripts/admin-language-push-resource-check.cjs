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
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : path.join(root, 'tmp/c02-push-resource-check');
  fs.mkdirSync(out, { recursive: true });
  const api = load('apps/web/app/admin/languagePushResources.ts'), core = load('packages/shared/src/privatePushReview.ts');
  const writer = load('apps/web/app/admin/languageWorkbook.ts'), importer = load('apps/web/app/admin/languageImport.ts');
  const mapping = load('apps/web/app/admin/language-export.generated.json'), catalog = load('apps/web/app/admin/language-catalog.generated.json');
  const fields = mapping.resources.filter(row => row.key.startsWith('push.'));
  const originals = [core.PRIVATE_PUSH_SOURCE_FILE, 'apps/web/app/admin/language-export.generated.json',
    'apps/web/app/admin/language-catalog.generated.json', 'rork-2026-main/expo/app.json'].map(file => ({ file, sha256: hash(fs.readFileSync(path.join(root, file))) }));
  const checks = [], proposals = {}, results = {};
  const check = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); console.error(name, error.message); } };
  const rowNumber = key => mapping.resources.findIndex(row => row.key === key) + 2;
  await check('Two fixed source phrases match the actual private worker branch and normalized source identity', () => {
    const content = fs.readFileSync(path.join(root, core.PRIVATE_PUSH_SOURCE_FILE), 'utf8');
    const file = ts.createSourceFile('worker.ts', content, ts.ScriptTarget.Latest, true);
    const fn = file.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === 'publicNotificationContent');
    const returned = fn.body.statements.find(ts.isReturnStatement).expression;
    const condition = fn.body.statements.filter(ts.isVariableStatement).flatMap(node => [...node.declarationList.declarations])
      .find(node => node.name.getText(file) === 'isPrivateMessage');
    assert.equal(condition.initializer.getText(file), 'Boolean(data.conversationId)');
    for (const spec of core.PRIVATE_PUSH_FIELDS) {
      const property = returned.properties.find(node => node.name.getText(file) === spec.field);
      assert.ok(ts.isConditionalExpression(property.initializer));
      assert.equal(property.initializer.condition.getText(file), 'isPrivateMessage');
      assert.ok(ts.isStringLiteral(property.initializer.whenTrue));
      assert.equal(property.initializer.whenTrue.text, spec.source);
    }
    assert.equal(mapping.sources.find(row => row.file === core.PRIVATE_PUSH_SOURCE_FILE).sha256, hash(content.replace(/\r\n?/g, '\n')));
  });
  for (const [label, locale, complete] of [['ckb-partial', 'ckb', false], ['ckb-pair', 'ckb', true], ['en', 'en', false]]) {
    await check(`Real ${label} Excel roundtrip yields only the two review texts`, async () => {
      const { workbook } = await writer.createLanguageWorkbook(locale), sheet = workbook.getWorksheet('Resources');
      for (const row of (complete ? fields : [fields[0]])) sheet.getCell(rowNumber(row.key), 2).value = locale === 'en' ? row.source + '!' : row.translation + ' \u0626\u200c\u0626';
      sheet.getCell(rowNumber(fields[0].key), 3).value = 'PRIVATE_TRANSLATOR_COMMENT';
      workbook.getWorksheet('Translations').getCell(2, 2).value += ' test';
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
      const proposal = await importer.reviewLanguageWorkbook(new Uint8Array(buffer).buffer, 'translations.xlsx', locale);
      assert.equal(proposal.valid, true, JSON.stringify(proposal.issues));
      const result = await api.createPrivatePushReview(proposal); proposals[label] = proposal; results[label] = result;
      assert.equal(result.document.resources.length, 2); assert.equal(result.document.excludedChanges, 2);
      assert.equal(result.document.proposalFingerprint, proposal.fingerprint);
      fs.writeFileSync(path.join(out, `${label}-review.json`), JSON.stringify(result.document, null, 2) + '\n');
    });
  }
  if (Object.keys(results).length === 3) {
    const target = value => value.changes.find(row => row.sheet === 'Resources' && row.field === 'Proposed translation');
    await check('Unchanged Sorani stays an explicit unapproved draft; English source stays separate', () => {
      const doc = results['ckb-partial'].document;
      assert.equal(doc.resources[1].origin, 'existing-review-draft'); assert.equal(doc.preview.body, fields[1].translation);
      assert.notEqual(doc.preview.body, doc.sourcePreview.body); assert.equal(doc.locale, 'ckb-IQ'); assert.equal(doc.direction, 'rtl');
      assert.equal(results.en.document.locale, 'en-US'); assert.equal(results.en.document.direction, 'ltr');
    });
    await check('Complete JSON roundtrip preserves Unicode, source IDs and hashes without granting approval', () => {
      for (const result of Object.values(results)) {
        const doc = JSON.parse(JSON.stringify(result.document)); assert.deepEqual(doc, result.document);
        assert.equal(doc.previewSha256, hash(JSON.stringify(doc.preview)));
        assert.equal(doc.runtimeReady, false); assert.equal(doc.approval, 'not-granted');
        assert.equal(doc.delivery, 'not-requested'); assert.equal(doc.activation, 'not-requested');
        assert.ok(doc.requiredReview.includes('literal-copy-privacy-review')); assert.ok(doc.requiredReview.includes('trusted-recipient-locale-integration'));
        assert.deepEqual(Object.keys(doc.preview).sort(), ['body', 'title']);
        for (const row of doc.resources) assert.equal(row.sourceHash, hash(row.source));
      }
    });
    await check('Translator comments, unrelated proposals and injected private notification metadata are excluded', async () => {
      const value = { ...proposals['ckb-pair'], sender: 'PRIVATE_SENDER', body: 'PRIVATE_MESSAGE', token: 'PRIVATE_DEVICE', recipient: 'PRIVATE_RECIPIENT' };
      const result = await api.createPrivatePushReview(value);
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE_TRANSLATOR_COMMENT|PRIVATE_SENDER|PRIVATE_MESSAGE|PRIVATE_DEVICE|PRIVATE_RECIPIENT/);
      assert.throws(() => core.renderPrivatePushReview({ ...result.document.preview, sender: 'PRIVATE_SENDER' }));
      assert.throws(() => core.renderPrivatePushReview({ notification: value }));
    });
    await check('Both conservative bounds pass exactly and reject the next UTF-16 unit without truncation', async () => {
      for (const spec of core.PRIVATE_PUSH_FIELDS) {
        const value = structuredClone(proposals['ckb-pair']);
        const row = value.changes.find(row => row.id === fields.find(field => field.key === spec.key).id && row.field === 'Proposed translation');
        row.after = '\u0626'.repeat(spec.limit); const result = await api.createPrivatePushReview(value);
        assert.equal(result.document.preview[spec.field], row.after);
        row.after += '\u0626'; await assert.rejects(api.createPrivatePushReview(value), /bound/);
        row.after = '\ud83d\udc9a'.repeat(spec.limit / 2); await api.createPrivatePushReview(value);
        row.after += '\ud83d\udc9a'; await assert.rejects(api.createPrivatePushReview(value), /bound/);
      }
    });
    await check('Malformed Unicode, controls, direction overrides and private-content parameters are rejected', async () => {
      for (const text of ['', ' ', '\u0000', '\ud800', '\udc00', '\u007f', '\u0085', 'first\nsecond', 'first\tsecond', '\u202eabc', '\u2067abc', '\u061cabc', '{sender}', '{{message}}', '{count, plural, other {messages}}']) {
        const value = structuredClone(proposals['ckb-pair']); target(value).after = text;
        await assert.rejects(api.createPrivatePushReview(value), undefined, JSON.stringify(text));
      }
    });
    await check('Sorani joins and literal markup are preserved as text, without template execution', async () => {
      const value = structuredClone(proposals['ckb-pair']); target(value).after = '\u0626\u200c\u0626\u200d\u0626 <b>literal</b> %s';
      assert.equal((await api.createPrivatePushReview(value)).document.preview.title, target(value).after);
    });
    await check('Invalid review, unknown locale, stale source, stale before-value and duplicate changes fail closed', async () => {
      for (const mutate of [v => v.valid = false, v => v.locale = '../ckb', v => v.locale = 'fr', v => v.issueCount = 1,
        v => v.issues.push({ message: 'invalid' }), v => v.fingerprint = '', v => v.changes.push({ ...target(v) }),
        v => target(v).before = 'stale', v => target(v).source = 'stale', v => target(v).reviewOnly = false,
        v => target(v).after = target(v).before]) {
        const value = structuredClone(proposals['ckb-pair']); mutate(value); await assert.rejects(api.createPrivatePushReview(value));
      }
    });
    await check('Missing or malformed unchanged text rejects the pair instead of silently mixing languages', async () => {
      const previous = fields[1].translation;
      try { for (const text of ['', '\u0000', '{message}']) { fields[1].translation = text; await assert.rejects(api.createPrivatePushReview(proposals['ckb-partial'])); } }
      finally { fields[1].translation = previous; }
    });
    await check('Source registry drift, duplicate resources, worker identity and version mismatch reject export', async () => {
      for (const key of ['source', 'sourceHash', 'id', 'file', 'status', 'delivery']) {
        const previous = fields[1][key]; try { fields[1][key] = 'drift'; await assert.rejects(api.createPrivatePushReview(proposals['ckb-partial'])); } finally { fields[1][key] = previous; }
      }
      mapping.resources.push({ ...fields[0] }); try { await assert.rejects(api.createPrivatePushReview(proposals.en)); } finally { mapping.resources.pop(); }
      for (const key of ['catalogHash', 'sourceAppVersion']) { const previous = mapping[key];
        try { mapping[key] = 'drift'; await assert.rejects(api.createPrivatePushReview(proposals.en)); } finally { mapping[key] = previous; } }
      const worker = mapping.sources.find(row => row.file === core.PRIVATE_PUSH_SOURCE_FILE), previous = worker.sha256;
      try { worker.sha256 = 'invalid'; await assert.rejects(api.createPrivatePushReview(proposals.en)); } finally { worker.sha256 = previous; }
      const language = catalog.languages.find(row => row.code === 'ckb'), locale = language.locale;
      try { language.locale = 'ar'; await assert.rejects(api.createPrivatePushReview(proposals['ckb-pair'])); } finally { language.locale = locale; }
    });
    await check('Snapshotting prevents proposal mutation during hashing from changing the output', async () => {
      const value = structuredClone(proposals['ckb-pair']), pending = api.createPrivatePushReview(value);
      target(value).after = 'MUTATED'; value.fingerprint = '0'.repeat(64); value.locale = 'en';
      assert.deepEqual(await pending, results['ckb-pair']);
    });
    await check('Non-push, unknown and comment-only changes do not create a notification export', async () => {
      for (const changes of [[], proposals.en.changes.filter(row => row.field === 'Translator comment'),
        proposals.en.changes.filter(row => row.sheet === 'Translations'), [{ ...target(proposals.en), id: mapping.resources[0].id }],
        [{ ...target(proposals.en), id: 'unknown' }]]) {
        const value = { ...proposals.en, changes }; assert.equal(api.hasPrivatePushChanges(value), false);
        await assert.rejects(api.createPrivatePushReview(value));
      }
    });
    await check('A real Excel proposal exceeding the adapter bound is blocked from export', async () => {
      const { workbook } = await writer.createLanguageWorkbook('ckb');
      workbook.getWorksheet('Resources').getCell(rowNumber(fields[0].key), 2).value = '\u0626'.repeat(121);
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
      const review = await importer.reviewLanguageWorkbook(new Uint8Array(buffer).buffer, 'translations.xlsx', 'ckb');
      assert.equal(review.valid, true); await assert.rejects(api.createPrivatePushReview(review), /bound/);
    });
  }
  await check('The live worker, app config and resource catalogs remain byte-identical and the check is local', () => {
    for (const row of originals) assert.equal(hash(fs.readFileSync(path.join(root, row.file))), row.sha256);
    assert.ok(mapping.resources.every(row => row.status === 'requires-review-not-active'));
    assert.equal(require('./master-scan-runner.cjs').stages.find(row => row.id === 'admin_language_push_resources').risk, 'local');
  });
  const report = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'), checks, originals,
    scope: 'Two existing private push resources: local literal preview/export only. No sender/message data, recipient lookup, backend integration, provider sending or human approval.',
    sources: ['packages/shared/src/privatePushReview.ts', 'apps/web/app/admin/languagePushResources.ts', 'apps/web/app/admin/PrivatePushReview.tsx', 'apps/web/app/admin/WorkbookReviewPanel.tsx']
      .map(file => ({ file, sha256: hash(fs.readFileSync(path.join(root, file))) })) };
  fs.writeFileSync(path.join(out, 'push-resource-results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
