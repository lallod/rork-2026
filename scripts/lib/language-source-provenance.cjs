const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const normalize = text => text.replace(/\r\n?/g, '\n');
const historicalSource = 'Admin set {target.targetType} status to {status}.';
const record = Object.freeze({
  id: `dynamic.${hash(historicalSource)}`,
  source: historicalSource,
  sourceHash: hash(historicalSource),
  files: 'supabase/functions/admin-moderate-content/index.ts',
  keys: 'admin.index.adminSetTargetTargettypeStatusTo.99e5e9',
  status: 'code-driven-template-adapter-required',
});

// These exact local sources were reviewed together. A code change requires a new review,
// not an automatic text search or an exception for any other missing registration.
const reviewedSources = Object.freeze([
  { file: record.files, sha256: '2d949a9ed81779e634a8a0b5a034ac1388aebf6c2707ab77879ad84ee04e9cb7' },
  { file: 'supabase/functions/_shared/moderation.ts', sha256: '003c169b5ee9ff38dd0502bbf1e622394fe5958f1140a1cee86c55686c35be28' },
  { file: 'supabase/candidates/c03-moderation-transactions/operations.sql', sha256: '3e124434d65240b538adc703ed0ba52ca676cb8ef8a7eac3d128a6fcaa33f503' },
].map(Object.freeze));

function reconcileDynamicProvenance(mapping, snapshot, contents) {
  assert.equal(snapshot.mappingHash, mapping.sourceHash, 'Historical mapping binding changed');
  const { sourceHash, ...payload } = snapshot;
  assert.equal(hash(JSON.stringify(payload)), sourceHash, 'Source evidence hash mismatch');
  const records = mapping.dynamic.filter(row => row.id === record.id);
  assert.equal(records.length, 1, 'Expected exactly one preserved historical registration');
  assert.deepEqual(records[0], record, 'Historical registration changed');
  assert.equal(new Set(mapping.dynamic.map(row => row.id)).size, mapping.dynamic.length, 'Duplicate dynamic registration');
  const located = new Set(snapshot.dynamicOccurrences.map(row => row.entryId));
  assert.equal(located.has(record.id), false, 'Historical registration is located again; reassess provenance');
  const missing = mapping.dynamic.filter(row => !located.has(row.id)).map(row => row.id);
  assert.equal(snapshot.counts.notLocatedDynamicEntries, missing.length, 'Unlocated count mismatch');
  assert.equal(snapshot.counts.locatedDynamicEntries, located.size, 'Located count mismatch');
  for (const source of reviewedSources) {
    const text = contents[source.file];
    assert.ok(typeof text === 'string' && Buffer.byteLength(text) <= 2 * 1024 * 1024 && !text.includes('\0'),
      `Missing or invalid reviewed source: ${source.file}`);
    assert.equal(hash(normalize(text)), source.sha256, `Reviewed source changed: ${source.file}`);
  }
  const wrapper = snapshot.sources.filter(row => row.file === record.files);
  assert.equal(wrapper.length, 1, 'Historical wrapper missing or duplicated in source inventory');
  assert.equal(wrapper[0].status, 'parsed', 'Historical wrapper is not parsed');
  assert.equal(wrapper[0].sha256, reviewedSources[0].sha256, 'Historical wrapper evidence is stale');

  return {
    schemaVersion: 1,
    boundary: 'Named local-source provenance only; no SQL execution, deployment, runtime translation or display acceptance.',
    mappingHash: mapping.sourceHash, sourceHash,
    recordedSourcesNotLocated: missing.length,
    retiredFromRecordedSource: [{
      entryId: record.id, recordedSource: record.source, recordedFile: record.files,
      status: 'retired-from-recorded-wrapper', reviewedSources,
      candidateSuccessor: {
        file: reviewedSources[2].file,
        routine: 'public.admin_moderate_content_atomic',
        field: 'public.moderation_status_events.reason',
        expression: "coalesce(reason, format('Admin set %s status to %s.', kind, decision))",
        parameterCorrespondence: { 'target.targetType': 'kind', status: 'decision' },
        evidence: 'reviewed-local-candidate-only',
      },
      currentDatabaseVerified: false, userVisibleVerified: false, runtimeTranslationVerified: false,
    }],
    unresolvedDynamicIds: missing.filter(id => id !== record.id),
  };
}

module.exports = { record, reviewedSources, reconcileDynamicProvenance };
