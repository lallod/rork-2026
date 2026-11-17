const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { syncSnapshot } = require('./admin-language-snapshot.cjs');
const { syncExportSnapshot } = require('./admin-language-export-snapshot.cjs');

function createDraftCatalogBundle() {
  const catalog = syncSnapshot(true), mapping = syncExportSnapshot(true);
  if (mapping.catalogHash !== catalog.sourceHash) throw new Error('Catalog source mismatch');
  const locales = catalog.languages.map(language => {
    const entries = {};
    const add = (row, translation, reviewOnly) => {
      if (Object.hasOwn(entries, row.id)) throw new Error('Duplicate catalog ID');
      entries[row.id] = { source: row.source, sourceHash: row.sourceHash, translation,
        reviewOnly, reviewReady: false };
    };
    for (const row of catalog.rows) add(row, language.code === 'ckb' ? row.translation : row.source, false);
    for (const row of mapping.dynamic) add(row, '', true);
    for (const row of mapping.resources) add(row, language.code === 'ckb' ? row.translation : row.source, true);
    return { locale: language.locale, catalogHash: catalog.sourceHash, mappingHash: mapping.sourceHash,
      draftEnabled: false, metadata: { direction: language.direction, fallback: language.fallback, font: language.font }, entries };
  });
  return { format: 'kurdlove.language-draft-source.v1', sourceAppVersion: catalog.sourceAppVersion,
    localCandidateOnly: true, locales };
}

module.exports = { createDraftCatalogBundle };
if (require.main === module) {
  try {
    const bundle = createDraftCatalogBundle(), serialized = JSON.stringify(bundle) + '\n';
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 2 || args[0] !== '--out')) throw new Error('Only --out <workspace-file> is supported; no installation command exists');
    if (args.length) {
      const root = path.resolve(__dirname, '..'), target = path.resolve(args[1]);
      if (!target.startsWith(root + path.sep)) throw new Error('Output must stay in this workspace');
      fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, serialized, { flag: 'wx' });
    }
    console.log(JSON.stringify({ localOnly: true, installed: false, sha256: crypto.createHash('sha256').update(serialized).digest('hex'),
      locales: bundle.locales.map(item => ({ locale: item.locale, rows: Object.keys(item.entries).length, draftEnabled: item.draftEnabled })) }));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
