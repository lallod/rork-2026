const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { syncSnapshot, fontFiles } = require('./admin-language-snapshot.cjs');
const root = path.resolve(__dirname, '..');
const output = 'rork-2026-main/expo/lib/i18n/language-pack-build.generated.json';
const sha = raw => crypto.createHash('sha256').update(raw).digest('hex');
const runtimeContracts = ['languagePackContract.ts', 'languageTemplateRules.ts', 'languageAuthorityContract.ts'];
function syncFile(file, serialized, check) {
  const target = path.join(root, file);
  const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').replace(/\r\n?/g, '\n') : null;
  if (existing === serialized) return;
  if (check) throw new Error(`App language build artifact is stale: ${file}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.${crypto.randomUUID()}.tmp`;
  try { fs.writeFileSync(temporary, serialized, { flag: 'wx' }); fs.renameSync(temporary, target); }
  finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function createBuildIdentity(catalog, fonts) {
  return { schemaVersion: 1, appVersion: catalog.sourceAppVersion, sourceHash: catalog.sourceHash,
    languages: catalog.languages.map(language => ({ code: language.code, locale: language.locale,
      direction: language.direction, fallbackLocale: catalog.languages.find(item => item.code === language.fallback)?.locale || language.locale,
      fontId: language.code === 'ckb' ? `fonts-${sha(JSON.stringify(fonts))}` : 'System' })),
    sources: catalog.rows.map(row => row.source).sort() };
}
function syncBuildIdentity(check = false) {
  const catalog = syncSnapshot(true);
  const fonts = fontFiles(fs.readFileSync(path.join(root, 'rork-2026-main/expo/lib/i18n/typography.ts'), 'utf8'))
    .map(font => ({ ...font, sha256: sha(fs.readFileSync(path.join(root, 'rork-2026-main/expo/assets/fonts', font.file))) }));
  const identity = createBuildIdentity(catalog, fonts), serialized = JSON.stringify(identity) + '\n';
  syncFile(output, serialized, check);
  // EAS archives this Expo app independently; generated copies keep one reviewed contract source.
  for (const file of runtimeContracts) {
    const source = `packages/shared/src/${file}`;
    const code = fs.readFileSync(path.join(root, source), 'utf8').replace(/\r\n?/g, '\n');
    syncFile(`rork-2026-main/expo/lib/i18n/pack-contract.generated/${file}`,
      `// Generated from ${source}. Do not edit; run scripts/language-pack-build.cjs.\n` + code, check);
  }
  return identity;
}
if (require.main === module) {
  try { const value = syncBuildIdentity(process.argv.includes('--check')); console.log(`App language identity: ${value.languages.length} bundled languages, ${value.sources.length} sources; no release activation.`); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { syncBuildIdentity, createBuildIdentity, output };
