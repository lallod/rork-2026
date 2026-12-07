const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const ts = require('typescript');
const { parse } = require('csv-parse/sync');
const { includeSource } = require('./rea-mobile-analysis.cjs');
const { scanArtifact } = require('./lib/artifact-secret-policy.cjs');

const root = path.resolve(__dirname, '..');
const app = 'rork-2026-main/expo/';
const output = 'docs/verification/rea-security-2026-10-22/';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const readJson = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const write = (name, value) => {
  fs.mkdirSync(path.join(root, output), { recursive: true });
  fs.writeFileSync(path.join(root, output, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};
const reviewedServerFiles = [
  'supabase/functions/_shared/supabase.ts',
  'supabase/functions/delete-account-soft/index.ts',
  'supabase/migrations/202606260001_initial_platform.sql',
  'supabase/migrations/202606290001_synthetic_user_metadata.sql',
  'supabase/migrations/202607100025_profile_self_lifecycle_guard.sql',
  'supabase/migrations/202607100034_active_real_admin_gate.sql',
  'supabase/migrations/202608010001_security_boundary_hardening.sql',
  'supabase/migrations/202608020003_data_export_retention_operations.sql',
  'supabase/migrations/202608020018_push_delivery_hardening.sql',
  'supabase/migrations/202609280002_private_attachment_reference_guards.sql',
  'supabase/migrations/202610160001_unmatched_conversation_access.sql',
];

function sourceReview() {
  const previous = readJson('docs/verification/rea-mobile-2026-10-22/source.json');
  const sources = [];
  const findings = [];
  for (const file of [...previous.sources.map(row => {
    assert.ok(includeSource(row.file), 'Only the existing source allowlist may be scanned');
    return app + row.file;
  }), ...reviewedServerFiles]) {
    const absolute = path.join(root, file);
    assert.ok(fs.lstatSync(absolute).isFile() && !fs.lstatSync(absolute).isSymbolicLink());
    assert.ok(fs.realpathSync(absolute).startsWith(fs.realpathSync(root) + path.sep));
    const bytes = fs.readFileSync(absolute), text = bytes.toString('utf8');
    sources.push({ file, bytes: bytes.length, sha256: hash(bytes) });
    const values = [text];
    if (/\.[cm]?[jt]sx?$/.test(file)) {
      const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false,
        file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      assert.equal(tree.parseDiagnostics.length, 0, `Parse failed: ${file}`);
      const visit = node => {
        if (ts.isStringLiteralLike(node)) values.push(node.text);
        ts.forEachChild(node, visit);
      };
      visit(tree);
    }
    const kinds = new Set();
    for (const value of values) {
      for (const kind of scanArtifact(value, '', { projectRef: 'jajzwkfwuoxkvisvznet' }).findings) kinds.add(kind);
    }
    // Never serialize the matched source text or a potential credential value.
    if (kinds.size) findings.push({ file, kinds: [...kinds].sort() });
  }
  const delta = previous.sources.filter(row =>
    sources.find(current => current.file === app + row.file).sha256 !== row.sha256).map(row => row.file);
  assert.deepEqual(delta.sort(), ['app/auth.tsx', 'lib/i18n/soraniManual.ts', 'lib/supabase/auth.ts']);
  const raw = fs.readFileSync(path.join(root, '.local/state/analysis-tools/mobile-20261022/rea.json'));
  assert.equal(hash(raw), '194b306a720ef8a664c1d88459ec2ea83616d9e323f0d78da4c7e11909d296fa');
  const result = JSON.parse(raw).normalized_result;
  const facts = result.graph.nodes.filter(node => ['endpoint', 'storage'].includes(node.kind)).map(node => ({
    nodeId: node.node_id,
    kind: node.kind,
    observations: node.observations.map(observation => ({
      mechanism: observation.properties?.mechanism,
      resolution: observation.properties?.resolution,
      file: observation.evidence?.location?.value?.source,
      line: observation.evidence?.location?.value?.start?.line,
    })),
  }));
  write('source-review.json', {
    schemaVersion: 1, at: new Date().toISOString(), taskIds: ['A02', 'A03', 'A04', 'A05', 'A06', 'B04', 'B05', 'B06', 'C04'],
    sourceCount: sources.length, appSourceCount: previous.sources.length, selectedServerFileCount: reviewedServerFiles.length,
    sourceFingerprint: hash(JSON.stringify(sources)), previousAppFingerprint: previous.sourceFingerprint,
    changedSinceRea: delta, sources,
    secretPatternReview: { findings, knownSecretStoreRead: false, valuesExported: false,
      scope: 'Existing artifact policy applied to raw allowlisted source and decoded JS/TS string literals. No credential store, .env, member data, Git history or arbitrary filesystem scan.',
      limit: 'Pattern-only detection is not proof that all secrets, obfuscated values or runtime leaks are absent.' },
    rea: { reusedRawSha256: hash(raw), rerun: false, endpointAndStorageFacts: facts,
      limits: ['Facts are static hints, not vulnerabilities or complete call graphs.',
        'The previous deep-flow graph is capacity-limited. A single storage fact does not cover all local stores.',
        'REA did not analyze SQL. Server checks here are manual source review, not live schema parity.',
        'Three source files changed after REA: two recovery messages, their Sorani translations and one comment. The security logic did not change.'] },
    liveTests: false, serverChanges: false, publishing: false,
  });
  console.log(JSON.stringify({ sources: sources.length, changedSinceRea: delta, findings,
    reaFacts: facts.length, liveTests: false }));
}

function refreshLanguage() {
  const catalogFile = 'apps/web/app/admin/language-catalog.generated.json';
  const before = readJson(catalogFile);
  require('./admin-language-export-snapshot.cjs').syncExportSnapshot();
  require('./admin-language-source-snapshot.cjs').syncSourceSnapshot();
  const after = readJson(catalogFile);
  const removed = before.rows.filter(row => !after.rows.some(next => next.id === row.id));
  const added = after.rows.filter(row => !before.rows.some(previous => previous.id === row.id));
  assert.equal(removed.length, 2);
  assert.equal(added.length, 2);
  assert.ok(removed.every(row => row.source.includes('complete MFA')));
  assert.ok(added.every(row => row.source.startsWith('Return to the ') && !row.source.includes('MFA')));
  for (const row of after.rows.filter(row => before.rows.some(previous => previous.id === row.id))) {
    assert.deepEqual(row, before.rows.find(previous => previous.id === row.id), 'Unrelated dictionary row changed');
  }
  write('language-delta.json', { taskIds: ['B01', 'B02', 'C02'], date: '2026-10-22',
    previousCatalogHash: before.sourceHash, currentCatalogHash: after.sourceHash,
    previousCount: before.rows.length, currentCount: after.rows.length, removed, added,
    unrelatedRowsUnchanged: after.rows.length - added.length, languageActivated: false,
    limit: 'Generated local admin export/source snapshots only; no published catalog or draft changed.' });
  console.log(JSON.stringify({ languageRows: after.rows.length, removed: removed.length, added: added.length }));
}

function reviewInventory(accept = false) {
  const acceptanceFile = 'docs/i18n/current-inventory-acceptance.json';
  const previous = readJson(acceptanceFile);
  assert.equal(previous.evidence, 'docs/verification/execution-order-2026-10-22/inventory-review.json');
  const oldDir = 'docs/verification/execution-order-2026-10-22/inventory/';
  const newDir = output + 'inventory-final/';
  const inspection = readJson(newDir + 'inspection.json');
  const normalizedHash = value => hash(value.replace(/\r\n/g, '\n'));
  const readGzip = file => zlib.gunzipSync(fs.readFileSync(path.join(root, file))).toString('utf8');
  for (const entry of previous.files) {
    assert.equal(normalizedHash(readGzip(oldDir + entry.name + '.gz')), entry.currentSha256);
    const now = inspection.files.find(row => row.name === entry.name);
    assert.equal(now.previousAcceptedSha256, entry.currentSha256);
    assert.equal(now.historicalSha256, entry.historicalSha256);
    assert.equal(normalizedHash(readGzip(newDir + entry.name + '.gz')), now.currentSha256);
    assert.equal(normalizedHash(fs.readFileSync(path.join(root, 'docs/i18n', entry.name), 'utf8')), entry.historicalSha256);
  }
  const counter = directory => {
    const counts = new Map();
    for (const row of parse(readGzip(directory + 'translation-source-occurrences.csv.gz'), { columns: true, skip_empty_lines: true })) {
      const key = JSON.stringify([row.file, row.source_text, row.kind, row.disposition, row.reason]);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  };
  const before = counter(oldDir), after = counter(newDir);
  const changes = [...new Set([...before.keys(), ...after.keys()])].flatMap(key => {
    const delta = (after.get(key) || 0) - (before.get(key) || 0);
    if (!delta) return [];
    const [file, source, kind, disposition, reason] = JSON.parse(key);
    return [{ file, source, kind, disposition, reason, delta }];
  });
  const expected = new Set([
    app + 'app/auth.tsx', app + 'lib/i18n/soraniManual.ts',
    'apps/web/app/admin/language-catalog.generated.json',
    'apps/web/app/admin/language-export.generated.json',
    'apps/web/app/admin/language-source.generated.json',
    'apps/web/app/admin/launch-status.generated.json',
  ]);
  const byFile = Object.fromEntries([...new Set(changes.map(row => row.file))].sort().map(file => [file, {
    added: changes.filter(row => row.file === file && row.delta > 0).reduce((sum, row) => sum + row.delta, 0),
    removed: changes.filter(row => row.file === file && row.delta < 0).reduce((sum, row) => sum - row.delta, 0),
  }]));
  assert.ok(Object.keys(byFile).every(file => expected.has(file)), 'Unexpected source-text changes require review');
  if (!accept) {
    write('inventory-review-final.json', { schemaVersion: 1, date: '2026-10-22', taskIds: ['B02', 'C02'],
      previousSnapshot: oldDir, currentSnapshot: newDir,
      purpose: 'Review exact text/classification multisets, ignoring shifted line/column positions in generated JSON. Not translation quality or launch approval.',
      byFile, changes, historicalCsvsPreserved: true, approved: false });
  } else {
    const reviewed = readJson(output + 'inventory-review-final.json');
    assert.deepEqual(changes, reviewed.changes, 'Reviewed inventory changed');
    assert.equal(reviewed.approved, true, 'Explicit local review must be recorded before accepting fingerprints');
    const next = { ...previous, date: '2026-10-22', evidence: output + 'inventory-review-final.json',
      files: inspection.files.map(({ name, historicalSha256, currentSha256 }) => ({ name, historicalSha256, currentSha256 })) };
    const target = path.join(root, acceptanceFile), temporary = target + '.rea-review.tmp';
    try { fs.writeFileSync(temporary, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' }); fs.renameSync(temporary, target); }
    finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  }
  console.log(JSON.stringify({ accepted: accept, byFile, differenceRows: changes.length }));
}

if (require.main === module) {
  const mode = process.argv[2];
  assert.ok(['source', 'language', 'inventory', 'accept-inventory'].includes(mode), 'Choose one explicit evidence operation');
  if (mode === 'source') sourceReview();
  else if (mode === 'language') refreshLanguage();
  else reviewInventory(mode === 'accept-inventory');
}
