const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '../../..');
const prefix = 'docs/verification/c04-candidate146-github-2026-11-17/';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
function bytes(file) {
  assert.ok(file && !file.includes('\\') && !path.posix.isAbsolute(file));
  assert.ok(!file.split('/').some(part => part === '..' || part === '.'));
  assert.ok(!/(^|\/)(?:\.env(?:\.|$)|\.git\/|node_modules\/|\.next[^/]*\/|\.wrangler\/)/.test(file));
  const real = fs.realpathSync(path.resolve(root, file));
  assert.ok(real.startsWith(root + path.sep));
  assert.ok(fs.statSync(real).isFile());
  return fs.readFileSync(real);
}
const json = file => JSON.parse(bytes(file));
const metadata = file => { const data = bytes(file); return { file, bytes: data.length, sha256: hash(data) }; };
const writeNew = (file, value) => fs.writeFileSync(path.join(root, file), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

const before = json(prefix + 'snapshot-refresh/before.json');
const names = ['catalog', 'export', 'source'];
const current = Object.fromEntries(names.map(name => [name, json(`apps/web/app/admin/language-${name}.generated.json`)]));
const previous = Object.fromEntries(before.files.map(row => {
  const data = zlib.gunzipSync(bytes(prefix + 'snapshot-refresh/' + row.archive));
  assert.equal(hash(data), row.sha256);
  return [row.name, JSON.parse(data)];
}));
assert.equal(current.export.catalogHash, current.catalog.sourceHash);
assert.equal(current.source.catalogHash, current.catalog.sourceHash);
assert.equal(current.source.mappingHash, current.export.sourceHash);
const exportResult = json(prefix + 'snapshot-refresh/export-check/export-results.json');
const sourceResult = json(prefix + 'snapshot-refresh/source-check/source-results.json');
assert.equal(exportResult.status, 'PASS');
assert.equal(sourceResult.ok, true);
assert.equal(sourceResult.sourceHash, current.source.sourceHash);
assert.ok([...exportResult.checks, ...sourceResult.checks].every(row => row.status === 'PASS'));

const oldRows = new Map(previous.catalog.rows.map(row => [row.id, row]));
const newRows = new Map(current.catalog.rows.map(row => [row.id, row]));
const catalogDelta = {
  before: oldRows.size,
  after: newRows.size,
  added: [...newRows.keys()].filter(id => !oldRows.has(id)),
  removed: [...oldRows.keys()].filter(id => !newRows.has(id)),
  changedExisting: [...newRows].filter(([id, row]) => oldRows.has(id) && JSON.stringify(oldRows.get(id)) !== JSON.stringify(row)).map(([id]) => id),
};
const now = new Date().toISOString();
const refresh = {
  format: 'kurdlove.c04-generated-language-reconciliation.v1',
  taskIds: ['C04'], recordedAt: now, result: 'PASS_LOCAL_GENERATED_METADATA_RECONCILIATION',
  reproduced: {
    checkedAt: '2026-11-17T13:29:54.618Z',
    catalog: 'Admin language snapshot is stale',
    export: 'Admin language snapshot is stale',
    source: 'Catalog and mapping identity differ',
    consequence: 'Current admin source package could not satisfy its existing snapshot/export identity checks.',
  },
  before: metadata(prefix + 'snapshot-refresh/before.json'),
  outputs: names.map(name => ({ name, ...metadata(`apps/web/app/admin/language-${name}.generated.json`), sourceHash: current[name].sourceHash })),
  catalogDelta,
  tests: [metadata(prefix + 'snapshot-refresh/export-check/export-results.json'), metadata(prefix + 'snapshot-refresh/source-check/source-results.json')],
  checks: { export: exportResult.checks.length, source: sourceResult.checks.length },
  languageReviewAccepted: false, appTranslationsEdited: false, runtimeJourneysApproved: [],
  limitation: 'Generated catalog/provenance and local XLSX bytes only. No new Excel browser, device, backend, human-language review or hosted-admin acceptance.',
};

const selectionFile = prefix + 'source-selection.json';
const selection = json(selectionFile);
const lockFile = 'docs/verification/b01-feed-startup146-build-2026-11-17/source-lock.json';
const lock = json(lockFile);
assert.equal(selection.sourceEvidence.sha256, metadata(lockFile).sha256);
assert.equal(selection.sourceEvidence.matching, 517);
assert.equal(Object.keys(lock.sourceControls).length, 517);
const adminFile = 'docs/verification/c03-data-edit-package-2026-10-22/source.json';
const admin = json(adminFile);
const selected = new Map();
function select(file, role) {
  const existing = selected.get(file);
  if (existing) {
    if (!existing.roles.includes(role)) existing.roles.push(role);
    return;
  }
  selected.set(file, { ...metadata(file), hashBasis: 'current-raw-file', roles: [role] });
}
// Reuse the already accepted full app source reconciliation; this is not a repeat app test.
for (const [file, sha256] of Object.entries(lock.sourceControls)) {
  selected.set('rork-2026-main/expo/' + file, {
    file: 'rork-2026-main/expo/' + file, sha256,
    hashBasis: 'recorded-android146-source-lock-and-517-file-reconciliation',
    roles: ['android146-source'],
  });
}
for (const row of admin.web.files) select('apps/web/' + row.file, 'current-admin-source-from-existing-114-file-manifest');
for (const row of admin.rootFiles) select(row.file, 'existing-admin-package-root-input');
for (const data of [current.catalog, current.export]) {
  for (const row of data.sources) select(row.file, 'language-generator-input');
}
const explicit = [
  'scripts/admin-language-snapshot.cjs', 'scripts/admin-language-export-snapshot.cjs',
  'scripts/admin-language-source-snapshot.cjs', 'scripts/admin-language-email-source.cjs',
  'scripts/admin-plan-snapshot.cjs', 'scripts/single-plan-check.cjs',
  'docs/i18n/translation-source-supplements.json', 'docs/plan-lock.json', 'PLAN.md',
  'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'packages/shared/package.json',
  'tsconfig.base.json',
];
for (const file of explicit) select(file, 'explicit-build-and-generator-input');
const files = [...selected.values()].sort((a, b) => a.file.localeCompare(b.file, 'en'));
const held = selection.entries.filter(row => !selected.has(row.path));
const heldCounts = {};
for (const row of held) heldCounts[row.category] = (heldCounts[row.category] || 0) + 1;
const report = {
  format: 'kurdlove.c04-selected-app-admin-inputs.v1', taskIds: ['C04'], recordedAt: now,
  result: 'EXPLICIT_APP_ADMIN_LANGUAGE_INPUTS_RECORDED_NOT_FINAL_SUBMISSION',
  method: 'Named prior manifests and current generator inputs only; no directory scan or dependency discovery.',
  evidence: [metadata(selectionFile), metadata(lockFile), metadata(adminFile)],
  selectedCount: files.length, files,
  languageSourceInventory: {
    file: 'apps/web/app/admin/language-source.generated.json',
    sourceHash: current.source.sourceHash,
    entries: current.source.sources.length,
    hashBasis: 'Generator normalized-LF source hashes, distinct from the raw-file hashes above.',
    sources: current.source.sources,
    meaning: 'Named provenance inputs only; source presence is not backend activation or translation acceptance.',
  },
  heldOutsideSelection: {
    source: selectionFile, count: held.length, categories: heldCounts,
    allUnselectedFilesPreserved: true,
    reason: 'Full workspace/CI input closure and backend/environment release binding remain open in C04. Generated caches and private machine state are not candidate inputs.',
  },
  boundaries: {
    completeRepositoryCommitList: false, fullBuildDependencyClosureProven: false,
    finalReleaseFrozen: false, canSubmit: false, backendDeploymentAuthorized: false,
    nativeBuildRepeated: false, nativeAppSourceRehashed: false,
    environmentUnchanged: true, noGitWrite: true, noNetwork: true,
    noProductionOrPublication: true, noNewUserFlowAcceptance: true,
  },
  next: 'Bind remaining CI/workspace inputs and current server/provider configuration before a separately scoped candidate submission. Do not rerun completed mobile flows for this metadata-only change.',
};
writeNew(prefix + 'snapshot-refresh/completion.json', refresh);
writeNew(prefix + 'selected-build-inputs.json', report);
console.log(JSON.stringify({ result: report.result, selectedFiles: files.length, checks: refresh.checks,
  catalogDelta: { before: oldRows.size, after: newRows.size, added: catalogDelta.added.length,
    removed: catalogDelta.removed.length, changedExisting: catalogDelta.changedExisting.length },
  heldCounts, languageProvenanceInputs: current.source.sources.length }));
