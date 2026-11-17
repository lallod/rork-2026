const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const ts = require('typescript');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), cache = new Map();
function load(file) {
  file = path.resolve(root, file); assert.ok(file.startsWith(root + path.sep));
  if (!path.extname(file)) file += '.ts';
  if (cache.has(file)) return cache.get(file);
  if (file.endsWith('.json')) { const data = JSON.parse(fs.readFileSync(file, 'utf8')); cache.set(file, data); return data; }
  const module = { exports: {} }, code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', code)(name => name.startsWith('.') ? load(path.resolve(path.dirname(file), name))
    : require(require.resolve(name, { paths: [path.join(root, 'apps/web')] })), module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : path.join(root, 'tmp/c02-email-resource-check');
  fs.mkdirSync(out, { recursive: true });
  const extractor = require('./admin-language-email-source.cjs'), captured = fs.readFileSync(extractor.sourceFile, 'utf8');
  const raw = JSON.parse(captured), evidence = extractor.emailSource(captured);
  const candidateContent = fs.readFileSync(extractor.subjectFile, 'utf8'), candidateRaw = JSON.parse(candidateContent);
  const candidates = extractor.emailSubjectCandidates(candidateContent, evidence);
  const mapping = load('apps/web/app/admin/language-export.generated.json'), fields = mapping.resources.filter(row => row.key.startsWith('email.'));
  const writer = load('apps/web/app/admin/languageWorkbook.ts'), importer = load('apps/web/app/admin/languageImport.ts');
  const core = load('packages/shared/src/providerEmailText.ts'), api = load('apps/web/app/admin/languageEmailResources.ts');
  const checks = [], proposals = {}, results = {};
  const check = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); console.error(name, error.message); } };
  const position = row => mapping.resources.findIndex(value => value.id === row.id) + 2;
  await check('Thirteen preview sources, 48 fields, five unknown subjects, seven disabled notices', () => {
    assert.deepEqual(mapping.providerEmails, evidence); assert.equal(evidence.templates.length, 13); assert.equal(evidence.rows.length, 48);
    assert.equal(evidence.missingSubjects.length, 5); assert.equal(evidence.templates.filter(row => row.noticeEnabled === false).length, 7);
    assert.equal(fields.filter(row => row.key.endsWith('.subject')).length, 8);
    assert.equal(evidence.templates.reduce((sum, row) => sum + row.blocks.filter(block => block.tag === 'token').length, 0), 1);
    assert.ok(!fields.some(row => row.source === '{Token}' || row.source.includes('ConfirmationURL')));
    assert.equal(evidence.configurationVerified, false); assert.equal(evidence.editingAvailable, false);
    assert.equal(evidence.sourceHash, sha(captured.replace(/\r\n?/g, '\n')));
  });
  await check('Every captured editable text has a stable source-bound identity and Sorani review draft', () => {
    for (const row of fields) {
      const original = [...evidence.rows, ...candidates.rows].find(value => value.key === row.key); assert.ok(original);
      assert.equal(row.source, original.source); assert.equal(row.id, `resource.${sha(row.key)}`); assert.equal(row.sourceHash, sha(row.source));
      assert.equal(core.providerEmailTextIssue(row.source, row.translation), null, row.key);
      assert.match(row.translation, /[\u0600-\u06ff]/); assert.equal(row.status, 'requires-review-not-active');
      assert.equal(core.providerEmailTextPreview(row.source, row.source, false), original.original || original.source);
    }
  });
  await check('Source parser rejects executable markup, changed links, hidden copy and unknown template expressions', () => {
    for (const body of ['<script>alert(1)</script>', '<h2 onclick="bad()">Hello</h2>', '<h2>Hello</h2><!--hidden-->',
      '<h2>Hello</h2><p><a href="https://bad.example">click</a></p>', '<h2>Hello</h2><p><img src="bad"></p>',
      '<h2>{{ .PrivateToken }}</h2>', '<h2>{{ if .Token }}text{{ end }}</h2>', '<h2>Hello</h2><p style="display:none">hidden</p>']) {
      const value = structuredClone(raw); value.templates[0].previewBodyHtml = body; assert.throws(() => extractor.emailSource(JSON.stringify(value)), undefined, body);
    }
    const duplicate = structuredClone(raw); duplicate.templates[1].id = duplicate.templates[0].id;
    assert.throws(() => extractor.emailSource(JSON.stringify(duplicate)));
  });
  await check('Parameters retain exact counts; plain copy rejects markup, header injection, bidi overrides and broken Unicode', () => {
    const original = 'From {OldEmail} to {Email}';
    for (const text of ['', ' ', 'From {Email}', '{OldEmail} {Email} {Email}', '{oldEmail} {Email}', '{{ .OldEmail }} {Email}',
      '<b>{OldEmail}</b> {Email}', '{OldEmail} {Email}\r\nBcc: x', '{OldEmail} {Email}\u202e', '{OldEmail} {Email}\ud800']) {
      assert.notEqual(core.providerEmailTextIssue(original, text), null); assert.throws(() => core.providerEmailTextPreview(original, text));
    }
    assert.equal(core.providerEmailTextIssue(original, '{Email} \u0626\u200c\u0626 {OldEmail}'), null);
    assert.equal(core.providerEmailTextIssue('Text', 'x'.repeat(4000)), null);
    assert.notEqual(core.providerEmailTextIssue('Text', 'x'.repeat(4001)), null);
    assert.equal(core.providerEmailTextPreview('Text', 'A & B "quoted"'), 'A &amp; B &quot;quoted&quot;');
    assert.equal(core.providerEmailTextPreview('Text', 'A & B "quoted"', false), 'A & B "quoted"');
  });
  for (const locale of ['ckb', 'en']) await check(`Real ${locale} XLSX export/import preserves all email fields and yields a review-only draft`, async () => {
    const { workbook, filename } = await writer.createLanguageWorkbook(locale), sheet = workbook.getWorksheet('Resources');
    for (const row of fields) { const cell = sheet.getCell(position(row), 2);
      assert.equal(cell.value, locale === 'ckb' ? row.translation : row.source); assert.equal(cell.alignment.readingOrder, locale === 'ckb' ? 'rtl' : 'ltr'); }
    sheet.getCell(position(fields[0]), 2).value += locale === 'ckb' ? '\u200c' : '!';
    sheet.getCell(position(fields[0]), 3).value = 'PRIVATE_COMMENT_NOT_DELIVERED';
    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
    const proposal = await importer.reviewLanguageWorkbook(bytes.buffer, filename, locale);
    assert.equal(proposal.valid, true, JSON.stringify(proposal.issues));
    proposals[locale] = proposal; results[locale] = await api.createProviderEmailReview(proposal);
    fs.writeFileSync(path.join(out, `${locale}-email-review.json`), JSON.stringify(results[locale].document, null, 2) + '\n');
    if (locale === 'ckb') fs.writeFileSync(path.join(out, filename), bytes);
  });
  if (results.ckb && results.en) {
    const target = value => value.changes.find(row => row.field === 'Proposed translation');
    await check('Review keeps missing subjects, placeholders, disabled notice flags and activation gates explicit', () => {
      for (const [locale, { document: doc }] of Object.entries(results)) {
        assert.equal(doc.templates.length, 13); assert.equal(doc.resources.length, 53);
        assert.equal(doc.templates.filter(row => row.subject === null).length, 5);
        assert.equal(doc.templates.filter(row => row.noticeEnabled === false).length, 7);
        assert.equal(doc.runtimeReady, false); assert.equal(doc.configurationVerified, false); assert.equal(doc.approval, 'not-granted');
        assert.equal(doc.delivery, 'not-requested'); assert.equal(doc.activation, 'not-requested');
        assert.equal(doc.direction, locale === 'ckb' ? 'rtl' : 'ltr'); assert.equal(doc.previewSha256, sha(JSON.stringify(doc.templates)));
        assert.equal(doc.excludedChanges, 1); assert.doesNotMatch(JSON.stringify(doc), /PRIVATE_COMMENT_NOT_DELIVERED/);
        for (const template of doc.templates) {
          const original = raw.templates.find(row => row.id === template.id);
          const params = text => (text.match(/\{\{ \.[A-Za-z]+ \}\}/g) || []).sort();
          assert.deepEqual(params(template.previewHtml), params(original.previewBodyHtml));
          assert.deepEqual(params(template.subject || ''), params(original.subject));
          assert.equal(template.sourcePreviewBodyHash, sha(original.previewBodyHtml));
          assert.doesNotMatch(template.previewHtml, /<script|onerror|onclick|https?:\/\//i);
        }
      }
    });
    await check('Adapter rejects stale review values, duplicates, bad locale and changed source identities', async () => {
      for (const mutate of [v => v.valid = false, v => v.locale = 'fr', v => v.issueCount = 1, v => v.fingerprint = '',
        v => v.issues.push({ message: 'problem' }), v => target(v).before = 'stale', v => target(v).source = 'stale',
        v => target(v).reviewOnly = false, v => v.changes.push({ ...target(v) }), v => target(v).after = target(v).before,
        v => target(v).after = '<script>bad</script>']) {
        const proposal = structuredClone(proposals.ckb); mutate(proposal); await assert.rejects(api.createProviderEmailReview(proposal));
      }
      for (const key of ['sourceHash', 'source', 'id', 'file', 'delivery', 'status']) {
        const previous = fields[1][key];
        try { fields[1][key] = 'drift'; await assert.rejects(api.createProviderEmailReview(proposals.ckb)); } finally { fields[1][key] = previous; }
      }
    });
    await check('Snapshotting isolates concurrent input changes and private extra properties are excluded', async () => {
      const value = { ...structuredClone(proposals.ckb), recipient: 'PRIVATE_RECIPIENT', accessToken: 'PRIVATE_TOKEN' };
      const pending = api.createProviderEmailReview(value); target(value).after = 'MUTATED'; value.locale = 'en'; value.fingerprint = '0'.repeat(64);
      const result = await pending; assert.deepEqual(result, results.ckb); assert.doesNotMatch(JSON.stringify(result), /PRIVATE_RECIPIENT|PRIVATE_TOKEN/);
    });
    await check('Comment-only and unrelated changes cannot produce an email draft', async () => {
      for (const changes of [[], proposals.ckb.changes.filter(row => row.field === 'Translator comment'), [{ ...target(proposals.ckb), id: 'unknown' }]]) {
        const proposal = { ...proposals.ckb, changes }; assert.equal(api.hasProviderEmailChanges(proposal), false);
        await assert.rejects(api.createProviderEmailReview(proposal));
      }
    });
  }
  await check('Five separately identified subject proposals retain upstream provenance without replacing captured inputs', () => {
    assert.deepEqual(mapping.providerEmailSubjects, candidates);
    const candidateRows = fields.filter(row => row.key.endsWith('.subject-candidate'));
    assert.equal(candidateRows.length, 5); assert.equal(new Set(fields.map(row => row.id)).size, 53);
    for (const spec of candidates.rows) {
      const template = raw.templates.find(row => row.id === spec.template);
      assert.equal(template.subject, ''); assert.equal(spec.subjectField, template.subjectField);
      const heading = evidence.rows.find(row => row.key === `email.${spec.template}.body.0`);
      assert.equal(spec.source, heading.source);
    }
    for (const mutate of [v => v.configurationVerified = true, v => v.status = 'approved', v => v.rows.pop(),
      v => v.rows[1].template = v.rows[0].template, v => v.rows[0].template = 'reset-password',
      v => v.rows[0].member = 'Recovery', v => v.rows[0].source = '{{ .Token }}',
      v => v.sourceUrl = 'https://evil.invalid', v => v.rows[0].source = '<b>Subject</b>']) {
      const value = structuredClone(candidateRaw); mutate(value);
      assert.throws(() => extractor.emailSubjectCandidates(JSON.stringify(value), evidence));
    }
  });
  for (const locale of ['ckb', 'en']) await check(`Real ${locale} subject-only XLSX proposals appear in review but never become active subjects`, async () => {
    const { workbook, filename } = await writer.createLanguageWorkbook(locale), sheet = workbook.getWorksheet('Resources');
    const subjectRows = fields.filter(row => row.key.endsWith('.subject-candidate'));
    for (const row of subjectRows) sheet.getCell(position(row), 2).value += locale === 'ckb' ? '\u200c' : '!';
    const proposal = await importer.reviewLanguageWorkbook(new Uint8Array(await workbook.xlsx.writeBuffer()).buffer, filename, locale);
    assert.equal(proposal.valid, true, JSON.stringify(proposal.issues)); assert.equal(api.hasProviderEmailChanges(proposal), true);
    const result = await api.createProviderEmailReview(proposal), doc = result.document;
    assert.equal(doc.templates.filter(row => row.subjectCandidate).length, 5);
    for (const row of subjectRows) {
      const template = doc.templates.find(value => `email.${value.id}.subject-candidate` === row.key);
      assert.equal(template.subject, null); assert.equal(template.subjectCandidate.text, (locale === 'ckb' ? row.translation : row.source) + (locale === 'ckb' ? '\u200c' : '!'));
      assert.equal(template.subjectCandidate.status, 'human-review-required-not-active');
      assert.equal(template.blocks[0].text, locale === 'ckb' ? row.translation : row.source);
      assert.equal(sheet.getCell(position(row), 11).value, '200 UTF-16 code units');
    }
    assert.deepEqual(doc.missingSubjects, evidence.missingSubjects); assert.equal(doc.configurationVerified, false);
    assert.equal(doc.delivery, 'not-requested'); assert.equal(doc.runtimeReady, false); assert.equal(doc.excludedChanges, 0);
    fs.writeFileSync(path.join(out, `${locale}-subject-only-review.json`), JSON.stringify(doc, null, 2) + '\n');
  });
  await check('Subject proposals reject oversized/header/markup/formula input and protected provenance edits', async () => {
    const { workbook, filename } = await writer.createLanguageWorkbook('ckb'), sheet = workbook.getWorksheet('Resources');
    const subjectRows = fields.filter(row => row.key.endsWith('.subject-candidate'));
    const invalid = ['x'.repeat(201), 'Subject\r\nBcc: x', '<b>Subject</b>', 'Subject\u202e', '{{ .Token }}'];
    subjectRows.forEach((row, index) => { sheet.getCell(position(row), 2).value = invalid[index]; });
    sheet.getCell(position(subjectRows[0]), 9).value = 'approved-live';
    const proposal = await importer.reviewLanguageWorkbook(new Uint8Array(await workbook.xlsx.writeBuffer()).buffer, filename, 'ckb');
    assert.equal(proposal.valid, false);
    for (const row of subjectRows) assert.ok(proposal.issues.some(issue => issue.row === position(row)));
    await assert.rejects(api.createProviderEmailReview(proposal));
    sheet.getCell(position(subjectRows[0]), 2).value = { formula: '1+1' };
    const formulaBytes = new Uint8Array(await workbook.xlsx.writeBuffer()).buffer;
    await assert.rejects(importer.reviewLanguageWorkbook(formulaBytes, filename, 'ckb'), /Formulas, links, objects/);
  });
  await check('Real workbook rejects removed parameters and altered protected email metadata', async () => {
    const { workbook, filename } = await writer.createLanguageWorkbook('ckb'), sheet = workbook.getWorksheet('Resources');
    const parameter = fields.find(row => row.source.includes('{NewEmail}'));
    sheet.getCell(position(parameter), 2).value = 'Missing parameter';
    sheet.getCell(position(fields[0]), 7).value = 'email.wrong.subject';
    const review = await importer.reviewLanguageWorkbook(new Uint8Array(await workbook.xlsx.writeBuffer()).buffer, filename, 'ckb');
    assert.equal(review.valid, false); assert.ok(review.issues.some(row => row.field === 'Resource key'));
    assert.ok(review.issues.some(row => row.field === 'Proposed translation'));
  });
  await check('Resource preview siblings have distinct identities while retaining locale and proposal resets', () => {
    const file = 'apps/web/app/admin/WorkbookReviewPanel.tsx', content = fs.readFileSync(path.join(root, file), 'utf8');
    const tree = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), keys = [];
    const names = ['NativePermissionReview', 'StoreTextReview', 'PrivatePushReview', 'ProviderEmailReview', 'LanguageDraftPanel'];
    function visit(node) {
      if (ts.isJsxSelfClosingElement(node) && names.includes(node.tagName.getText(tree))) {
        const attr = node.attributes.properties.find(prop => ts.isJsxAttribute(prop) && prop.name.getText(tree) === 'key');
        const expression = attr?.initializer?.expression;
        assert.ok(expression && ts.isTemplateExpression(expression)); assert.ok(expression.head.text);
        assert.deepEqual(expression.templateSpans.map(span => span.expression.getText(tree)), ['locale', 'review.fingerprint']);
        keys.push(expression.head.text);
      }
      ts.forEachChild(node, visit);
    }
    visit(tree); assert.equal(keys.length, 5); assert.equal(new Set(keys).size, 5);
    assert.equal(require('./master-scan-runner.cjs').stages.find(row => row.id === 'admin_language_email_resources').risk, 'local');
  });
  const report = { task: 'C02', checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'), checks,
    counts: { templates: 13, capturedEmailFields: 48, subjectProposals: 5, emailFields: 53, uniqueSourceTexts: new Set(fields.map(row => row.source)).size, unresolvedSubjects: 5, disabledNotices: 7 },
    boundary: 'Read-only provider preview capture; local XLSX and JSON review only. No provider write, sending, SMTP, auth, language activation or deployment.',
    sources: [extractor.sourceFile, extractor.subjectFile, 'docs/i18n/provider-email-ckb-draft.json', 'scripts/admin-language-email-source.cjs', 'packages/shared/src/providerEmailText.ts',
      'apps/web/app/admin/languageEmailResources.ts', 'apps/web/app/admin/ProviderEmailReview.tsx', 'apps/web/app/admin/languageWorkbook.ts', 'apps/web/app/admin/languageImport.ts']
      .map(file => ({ file, sha256: sha(fs.readFileSync(path.join(root, file))) })) };
  fs.writeFileSync(path.join(out, 'readback.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
