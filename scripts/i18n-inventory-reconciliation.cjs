const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { parse } = require('csv-parse/sync');
const { createInMemoryInventory } = require('./lib/in-memory-i18n-inventory.cjs');

// Read-only reconciliation: export a new evidence snapshot, never approve or replace source CSVs.
const root = path.resolve(__dirname, '..');
assert.equal(process.argv.length, 3, 'Supply a new workspace evidence directory');
const output = path.resolve(root, process.argv[2]);
assert.ok(output.startsWith(path.join(root, 'docs', 'verification') + path.sep));
assert.ok(!fs.existsSync(output), 'Evidence snapshot must be new');
const digest = value => crypto.createHash('sha256').update(value.replace(/\r\n/g, '\n')).digest('hex');
const previous = JSON.parse(fs.readFileSync(path.join(root, 'docs/i18n/current-inventory-acceptance.json'), 'utf8'));
const inventory = createInMemoryInventory({ root });
inventory.run();
const files = inventory.names().filter(name => name.endsWith('.csv')).map(name => {
  const historical = fs.readFileSync(path.join(root, 'docs/i18n', name), 'utf8');
  const current = inventory.read(name);
  const accepted = previous.files.find(row => row.name === name);
  assert.equal(digest(historical), accepted.historicalSha256, `${name}: historical input changed`);
  const beforeRows = parse(historical, { columns: true, skip_empty_lines: true });
  const currentRows = parse(current, { columns: true, skip_empty_lines: true });
  const beforeSet = new Set(beforeRows.map(row => JSON.stringify(row)));
  const currentSet = new Set(currentRows.map(row => JSON.stringify(row)));
  return {
    name, historicalSha256: digest(historical), previousAcceptedSha256: accepted.currentSha256,
    currentSha256: digest(current), changedSinceAcceptance: accepted.currentSha256 !== digest(current),
    historicalRows: beforeRows.length, currentRows: currentRows.length,
    // The previous acceptance recorded hashes, not CSV bodies. Do not mislabel this as a previous-acceptance row diff.
    addedOrChangedVersusHistorical: currentRows.filter(row => !beforeSet.has(JSON.stringify(row))).length,
    removedOrChangedVersusHistorical: beforeRows.filter(row => !currentSet.has(JSON.stringify(row))).length,
  };
});
const result = {
  schemaVersion: 1, taskIds: ['B02'], at: new Date().toISOString(), previousEvidence: previous.evidence,
  historicalCsvsPreserved: true, approved: false, qualityApproval: false, files,
  limits: ['Row differences compare immutable historical CSVs; previous accepted outputs are available as hashes only.',
    'Generated source inventory is not human translation approval or physical mobile acceptance.'],
};
fs.mkdirSync(output, { recursive: true });
for (const file of files) fs.writeFileSync(path.join(output, file.name + '.gz'), zlib.gzipSync(inventory.read(file.name)), { flag: 'wx' });
fs.writeFileSync(path.join(output, 'inspection.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(files.map(({ name, changedSinceAcceptance, historicalRows, currentRows, addedOrChangedVersusHistorical, removedOrChangedVersusHistorical }) => ({
  name, changedSinceAcceptance, historicalRows, currentRows, historicalAddedOrChanged: addedOrChangedVersusHistorical,
  historicalRemovedOrChanged: removedOrChangedVersusHistorical,
})), null, 2));
