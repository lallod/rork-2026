const fs = require('node:fs');
const path = require('node:path');
const { initialize, analyzeSql, hash, normalize, migrationPath } = require('./lib/language-sql-sources.cjs');
const root = path.resolve(__dirname, '..');

async function classify() {
  await initialize();
  const inputs = ['apps/web/app/admin/language-catalog.generated.json',
    'apps/web/app/admin/language-export.generated.json', 'apps/web/app/admin/language-source.generated.json'];
  const raw = inputs.map(file => fs.readFileSync(path.join(root, file), 'utf8'));
  const [catalog, mapping, source] = raw.map(JSON.parse);
  if (source.schemaVersion !== 6 || source.catalogHash !== catalog.sourceHash || source.mappingHash !== mapping.sourceHash
    || mapping.catalogHash !== catalog.sourceHash) throw new Error('Source artifact contract mismatch');
  const { sourceHash, ...payload } = source;
  if (hash(JSON.stringify(payload)) !== sourceHash) throw new Error('Source artifact hash mismatch');
  const entries = new Map();
  for (const row of catalog.rows) {
    if (entries.has(normalize(row.source))) throw new Error('Ambiguous catalog source');
    entries.set(normalize(row.source), row);
  }
  const files = source.sources.filter(item => item.file.endsWith('.sql'));
  if (!files.length || files.length > 500 || new Set(files.map(item => item.file)).size !== files.length) throw new Error('Invalid SQL inventory');
  const results = [];
  for (const file of files) {
    if (!migrationPath.test(file.file)) throw new Error('SQL source path outside inventory boundary');
    const target = path.join(root, file.file);
    if (!fs.realpathSync(target).startsWith(fs.realpathSync(root) + path.sep) || fs.statSync(target).size > 2 * 1024 * 1024) throw new Error('Source path or size rejected');
    const content = fs.readFileSync(target, 'utf8');
    if (hash(normalize(content)) !== file.sha256) throw new Error(`Inventoried SQL changed: ${file.file}`);
    results.push(analyzeSql(file.file, content, entries));
  }
  const occurrences = results.flatMap(file => file.occurrences), index = new Map();
  for (const row of occurrences) {
    const key = `${row.file}\n${row.runtimeId}`;
    index.set(key, [...(index.get(key) || []), row.id]);
  }
  const known = new Set(files.map(row => row.file));
  const contexts = mapping.contexts.filter(row => known.has(row.file)).map(row => {
    const found = index.get(`${row.file}\n${row.runtimeId}`) || [];
    const keys = results.find(file => file.file === row.file).keyReferences.filter(key => key.runtimeId === row.runtimeId);
    return { id: row.id, runtimeId: row.runtimeId, file: row.file, recordedLines: row.lines,
      status: found.length ? 'historical-literal-found' : keys.length ? 'technical-json-key-not-text-value' : 'not-confirmed-as-literal',
      occurrenceIds: found, keyReferences: keys };
  });
  const counts = { files: results.length, statements: results.reduce((sum, row) => sum + row.statements, 0),
    routines: results.reduce((sum, row) => sum + row.routines.length, 0),
    limitations: results.reduce((sum, row) => sum + row.limitations.length, 0),
    occurrences: occurrences.length, entries: new Set(occurrences.map(row => row.runtimeId)).size,
    recordedContexts: contexts.length, confirmedHistoricalContexts: contexts.filter(row => row.occurrenceIds.length).length,
    technicalKeyContexts: contexts.filter(row => row.status === 'technical-json-key-not-text-value').length,
    unconfirmedContexts: contexts.filter(row => row.status === 'not-confirmed-as-literal').length,
    whitespaceNormalizedOccurrences: occurrences.filter(row => row.match === 'unique-whitespace-normalized').length,
    classifications: Object.fromEntries(['data-assignment', 'sql-expression', 'raise-message', 'routine-string'].map(kind =>
      [kind, occurrences.filter(row => row.kind === kind).length])), currentDatabaseProofs: 0, runtimeTranslationProofs: 0 };
  const data = { schemaVersion: 1, ruleVersion: 'kurdlove.historical-sql-source.v1',
    parser: { package: 'libpg-query', version: require('libpg-query/package.json').version, grammarVersions: [...new Set(results.map(row => row.parserVersion))] },
    boundary: 'Existing inventoried migration files only; parse without SQL execution. Historical source is not a current database or mobile translation acceptance.',
    inputs: inputs.map((file, index) => ({ file, sha256: hash(raw[index]) })),
    sourceHash, catalogHash: catalog.sourceHash, mappingHash: mapping.sourceHash,
    counts, files: results.map(({ occurrences: _occurrences, ...file }) => file), occurrences, contexts };
  return { ...data, classificationHash: hash(JSON.stringify(data)) };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--out-dir' || !/^(?:tmp|docs\/verification)\/[A-Za-z0-9_/-]+$/.test(args[1])
    || args[1].split('/').some(part => !part || part === '..')) throw new Error('Use --out-dir with a new workspace evidence directory');
  const output = path.resolve(root, args[1]);
  if (!output.startsWith(root + path.sep) || fs.existsSync(output)) throw new Error('Evidence directory must be new');
  let parent = path.dirname(output);
  while (!fs.existsSync(parent)) parent = path.dirname(parent);
  if (fs.realpathSync(parent) !== fs.realpathSync(root) && !fs.realpathSync(parent).startsWith(fs.realpathSync(root) + path.sep)) throw new Error('Evidence directory leaves workspace');
  const data = await classify();
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, 'classification.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ...data.counts, classificationHash: data.classificationHash }, null, 2));
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { classify };
