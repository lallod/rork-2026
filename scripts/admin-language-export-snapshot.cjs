const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parse } = require('csv-parse/sync');
const runtime = require('./admin-language-snapshot.cjs');
const { emailSource, emailSubjectCandidates, normalizeText: emailText, sourceFile: emailFile, subjectFile } = require('./admin-language-email-source.cjs');
const root = path.resolve(__dirname, '..');
const output = 'apps/web/app/admin/language-export.generated.json';
const inputs = ['docs/i18n/translation-context-catalog-draft.csv', 'docs/i18n/active-app-sorani-coverage.csv',
  'docs/i18n/backend-text-field-register.csv', 'docs/store-submission/store-metadata.json',
  'rork-2026-main/expo/app.json', 'rork-2026-main/expo/lib/i18n/soraniDynamic.ts',
  'supabase/functions/send-push-notification/index.ts', emailFile, 'docs/i18n/provider-email-ckb-draft.json', subjectFile];
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const normalized = value => value.replace(/\s+/g, ' ').trim();
function csv(content, headers) {
  const rows = parse(content, { bom: true, columns: actual => {
    if (new Set(actual).size !== actual.length || headers.some(header => !actual.includes(header))) throw new Error('Invalid source CSV headers');
    return actual;
  }, skip_empty_lines: true, max_record_size: 262144 });
  if (!rows.length || rows.length > 100000) throw new Error('Source CSV row count outside bound');
  return rows;
}
function createExportSnapshot(catalog, contents) {
  for (const file of inputs) if (typeof contents[file] !== 'string') throw new Error(`Missing export input: ${file}`);
  const exact = new Map(catalog.rows.map(row => [row.source, row]));
  const normalizedRows = new Map();
  for (const row of catalog.rows) {
    const key = normalized(row.source);
    normalizedRows.set(key, [...(normalizedRows.get(key) || []), row]);
  }
  const contexts = [], seen = new Set();
  const contextRows = csv(contents[inputs[0]], ['context_id', 'source_text', 'surface', 'file', 'namespace', 'lines', 'property_or_context', 'final_disposition']);
  for (const row of contextRows) {
    if (!/^[a-f0-9]{16}$/.test(row.context_id) || seen.has(row.context_id)) throw new Error('Invalid or duplicate existing context ID');
    seen.add(row.context_id);
    // Historical, technical and private/test-data contexts never become translation rows.
    if (row.final_disposition === 'exclude' || !['mobile-app', 'mobile-components', 'mobile-constants', 'mobile-context', 'mobile-runtime', 'backend-edge', 'backend-sql', 'native-config'].includes(row.surface)) continue;
    if (!/^(?:rork-2026-main\/expo|supabase)\/[A-Za-z0-9_+()./\[\] -]+$/.test(row.file) || row.file.split('/').includes('..')) throw new Error('Invalid source context path');
    if (/\/lib\/i18n\/|(?:synthetic|seed|fixture|localProfiles|localCurrentUser)/i.test(row.file)) continue;
    const direct = exact.get(row.source_text);
    const candidates = normalizedRows.get(normalized(row.source_text)) || [];
    const match = direct || (candidates.length === 1 ? candidates[0] : undefined);
    if (!match) continue;
    contexts.push({ id: row.context_id, runtimeId: match.id, namespace: row.namespace, surface: row.surface,
      file: row.file, lines: row.lines, context: row.property_or_context, match: direct ? 'exact' : 'unique-whitespace-normalized',
      recordedSourceHash: sha(row.source_text), status: 'recorded-context-not-fresh-location-proof' });
  }
  contexts.sort((a, b) => a.id.localeCompare(b.id));
  const coverage = csv(contents[inputs[1]], ['status', 'source_text', 'files', 'suggested_keys']);
  const dynamic = coverage.filter(row => row.status === 'dynamic-runtime').map(row => ({
    id: `dynamic.${sha(row.source_text)}`, source: row.source_text, sourceHash: sha(row.source_text),
    files: row.files, keys: row.suggested_keys, status: 'code-driven-template-adapter-required',
  }));
  if (new Set(dynamic.map(row => row.id)).size !== dynamic.length) throw new Error('Duplicate recorded dynamic source');
  const fields = csv(contents[inputs[2]], ['table', 'column', 'storage_type', 'disposition', 'reason']).map(row => {
    if (![row.table, row.column].every(value => /^[a-z_][a-z0-9_]*$/.test(value))) throw new Error('Invalid field register name');
    return { table: row.table, column: row.column, type: row.storage_type, disposition: row.disposition, reason: row.reason };
  });
  const definitions = runtime.literal(runtime.declaration(contents[inputs[5]], 'knownSoraniLabels'));
  const glossary = Object.entries(definitions).map(([source, translation]) => ({ source, translation, status: 'existing-runtime-term-not-human-approved' }));
  const resources = [];
  const append = (key, source, file, delivery) => {
    if (typeof source !== 'string' || !source.trim()) throw new Error(`Missing resource ${key}`);
    resources.push({ id: `resource.${sha(key)}`, key, source, sourceHash: sha(source),
      translation: exact.get(source)?.translation || '', file, delivery, status: 'requires-review-not-active' });
  };
  const config = JSON.parse(contents[inputs[4]]).expo;
  for (const [plugin, property] of [['expo-image-picker', 'photosPermission'], ['expo-image-picker', 'cameraPermission'], ['expo-location', 'locationWhenInUsePermission'], ['expo-audio', 'microphonePermission']]) {
    const entry = config.plugins.find(value => Array.isArray(value) && value[0] === plugin);
    append(`native.${plugin}.${property}`, entry?.[1]?.[property], inputs[4], 'native-build-required');
  }
  const store = JSON.parse(contents[inputs[3]]);
  for (const [platform, keys] of [['apple', ['name', 'subtitle', 'promotionalText', 'description', 'keywords']], ['google', ['appName', 'shortDescription', 'fullDescription']]]) {
    for (const key of keys) append(`store.${platform}.${key}`, store[platform]?.[key], inputs[3], 'store-portal-required-draft-copy-H07-review');
  }
  for (const [key, source] of [['privateMessageTitle', 'New message'], ['privateMessageBody', 'You have a new message in KurdLove.']]) {
    if (!contents[inputs[6]].includes(JSON.stringify(source))) throw new Error(`Push source changed: ${key}`);
    append(`push.${key}`, source, inputs[6], 'server-template-adapter-required');
  }
  const providerEmails = emailSource(contents[emailFile]);
  const emailDraft = JSON.parse(contents[inputs[8]]);
  if (emailDraft.format !== 'kurdlove.provider-email-draft.v1' || emailDraft.locale !== 'ckb-IQ'
    || emailDraft.status !== 'human-review-required-not-active'
    || Object.keys(emailDraft.translations).some(key => !providerEmails.rows.some(row => row.source === key))) throw new Error('Invalid provider email draft');
  for (const row of providerEmails.rows) {
    append(row.key, row.source, emailFile, 'provider-preview-only; SMTP/locale/delivery integration and human review required');
    const translation = emailDraft.translations[row.source];
    if (typeof translation !== 'string' || !translation.trim()) throw new Error(`Missing email draft ${row.key}`);
    const parameters = text => JSON.stringify((text.match(/\{[A-Za-z]+\}/g) || []).sort());
    if (emailText(translation) !== translation || parameters(translation) !== parameters(row.source)) throw new Error(`Invalid email draft parameters ${row.key}`);
    resources[resources.length - 1].translation = translation;
  }
  const providerEmailSubjects = emailSubjectCandidates(contents[subjectFile], providerEmails);
  for (const row of providerEmailSubjects.rows) {
    append(row.key, row.source, subjectFile, 'upstream-subject-candidate-only; effective provider configuration and human review unverified');
    const translation = emailDraft.translations[row.source];
    if (typeof translation !== 'string' || emailText(translation) !== translation || /[{}]/.test(translation)) throw new Error('Missing subject review draft');
    resources[resources.length - 1].translation = translation;
  }
  const sources = inputs.map(file => ({ file, sha256: sha(contents[file].replace(/\r\n?/g, '\n')) }));
  return { schemaVersion: 1, catalogHash: catalog.sourceHash, sourceAppVersion: catalog.sourceAppVersion,
    sourceHash: sha(JSON.stringify({ catalog: catalog.sourceHash, sources })), sources, contexts, dynamic, resources, glossary, fields, providerEmails, providerEmailSubjects,
    counts: { dictionary: catalog.rows.length, mappedContexts: contexts.length, withoutContext: catalog.rows.filter(row => !contexts.some(context => context.runtimeId === row.id)).length,
      dynamic: dynamic.length, resources: resources.length, glossary: glossary.length, fieldDefinitions: fields.length } };
}
function syncExportSnapshot(check = false) {
  const catalog = runtime.syncSnapshot(check);
  const contents = Object.fromEntries(inputs.map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
  const snapshot = createExportSnapshot(catalog, contents), serialized = JSON.stringify(snapshot) + '\n';
  const target = path.join(root, output);
  if (check) {
    if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== serialized) throw new Error('Language export snapshot is stale');
  } else if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== serialized) {
    const temporary = `${target}.${crypto.randomUUID()}.tmp`;
    try { fs.writeFileSync(temporary, serialized, { flag: 'wx' }); fs.renameSync(temporary, target); }
    finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  }
  return snapshot;
}
if (require.main === module) {
  try { console.log(JSON.stringify(syncExportSnapshot(process.argv.includes('--check')).counts)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { createExportSnapshot, syncExportSnapshot, inputs, output, csv };
