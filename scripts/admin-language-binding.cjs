const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const esbuild = require('esbuild'), crypto = require('node:crypto');
const { syncBuildIdentity } = require('./language-pack-build.cjs');
const { createDraftCatalogBundle } = require('./admin-language-draft-catalog.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const ROOT = path.resolve(__dirname, '..');
const PROJECT = 'jajzwkfwuoxkvisvznet', PROJECT_ORIGIN = `https://${PROJECT}.supabase.co`;
const ADMIN_ORIGIN = 'https://kurdlove-admin-staging.pages.dev';
const PUBLIC_ORIGIN = 'https://kurdlove-language-staging.lalo-peshawa.workers.dev';
const EVIDENCE = 'docs/verification/c02-language-edge-runtime-2026-10-07/';
const INPUTS = [EVIDENCE + 'admin-https-deployment.json', EVIDENCE + 'hosting-deployment.json',
  'docs/verification/c02-hosted-draft-test-2026-10-07/acceptance.json'];
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const hashPattern = /^[a-f0-9]{64}$/;

function load(file) {
  const result = esbuild.buildSync({ absWorkingDir: ROOT, entryPoints: [file], bundle: true, write: false,
    platform: 'node', target: 'node22', format: 'cjs', packages: 'external', metafile: true });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', result.outputFiles[0].text)(require, module, module.exports);
  return { api: module.exports, sources: Object.keys(result.metafile.inputs) };
}

function createBinding(identity, catalogs, admin, worker, registered, runtime, contract) {
  assert.equal(admin.projectRef, PROJECT); assert.equal(admin.project, 'kurdlove-admin-staging');
  assert.equal(admin.http.origin, ADMIN_ORIGIN); assert.equal(admin.projectCreated, true);
  assert.equal(admin.http.tlsValidation, true); assert.equal(admin.http.files.length, admin.uploadedFiles);
  assert.ok(admin.http.files.length > 0 && admin.http.files.every(row => row.matched === true));
  assert.equal(worker.workerName, 'kurdlove-language-staging'); assert.equal(worker.originVerified, true);
  assert.equal(worker.deployed.origin, PUBLIC_ORIGIN); assert.equal(worker.deployed.sourceReadbackExact, true);
  assert.equal(worker.deployed.activeLanguageDelivery, false);
  assert.equal(registered.projectRef, PROJECT); assert.equal(registered.ok, true);
  assert.equal(registered.independentReadback, true); assert.equal(registered.cleanup.database, true);
  assert.equal(registered.remote.gatePresent, false);
  assert.equal(identity.schemaVersion, 1); assert.equal(catalogs.sourceAppVersion, identity.appVersion);
  assert.equal(identity.languages.length, 2); assert.equal(catalogs.locales.length, 2);
  const registrations = registered.after.registry;
  assert.equal(registrations.length, 2);
  assert.deepEqual(registrations.map(row => row.locale).sort(), ['ckb-IQ', 'en-US']);
  assert.equal(new Set(identity.sources).size, identity.sources.length);
  const appContext = { environment: 'staging', projectOrigin: PROJECT_ORIGIN, publicOrigin: PUBLIC_ORIGIN,
    sourceHash: identity.sourceHash, appVersion: identity.appVersion, releases: {} };
  const languages = identity.languages.map(language => {
    const seed = catalogs.locales.find(row => row.locale === language.locale);
    const current = registrations.find(row => row.locale === language.locale);
    assert.ok(seed && current); assert.equal(seed.draftEnabled, false); assert.equal(current.draft_enabled, false);
    assert.equal(seed.catalogHash, identity.sourceHash); assert.equal(current.catalog_hash, identity.sourceHash);
    assert.match(current.mapping_hash, hashPattern);
    const packEntries = Object.entries(seed.entries).filter(([, row]) => row.reviewOnly === false);
    assert.deepEqual(packEntries.map(([, row]) => row.source).sort(), [...identity.sources].sort());
    for (const [id, row] of packEntries) {
      assert.equal(id, `runtime.${sha(row.source)}`); assert.equal(row.sourceHash, sha(row.source));
    }
    assert.ok(Number.isSafeInteger(current.entries) && current.entries >= Object.keys(seed.entries).length);
    const scopeText = runtime.languagePackScopeText(identity, appContext, language.locale);
    const build = contract.validateLanguagePackBuild({ scope: sha(scopeText), sourceHash: identity.sourceHash,
      appVersion: identity.appVersion, locale: language.locale, direction: language.direction,
      fallbackLocale: language.fallbackLocale, fontId: language.fontId, publicOrigin: PUBLIC_ORIGIN, sources: identity.sources });
    const base = { locale: language.locale, catalogHash: identity.sourceHash, mappingHash: current.mapping_hash };
    return { locale: language.locale, scopeText, build, base,
      counts: { mobilePackSources: packEntries.length, repositoryDraftEntries: Object.keys(seed.entries).length,
        recordedStagingEntries: current.entries, outsideMobilePack: current.entries - packEntries.length },
      admin: { build, base, writeUrl: PROJECT_ORIGIN + '/functions/v1/c02-language-draft-command',
        readUrl: PROJECT_ORIGIN + '/functions/v1/c02-language-draft-read',
        releaseUrl: PROJECT_ORIGIN + '/functions/v1/c02-language-release', draftEnabled: false, releaseEnabled: false },
      edge: { format: 'kurdlove.language-edge.v1', projectRef: PROJECT, adminOrigin: ADMIN_ORIGIN,
        publicKey: '', releaseEnabled: false, deliveryEnabled: false, build },
      proxy: { enabled: false, publicOrigin: PUBLIC_ORIGIN, scope: build.scope } };
  });
  assert.deepEqual(languages.map(row => row.locale).sort(), ['ckb-IQ', 'en-US']);
  const sorani = languages.find(row => row.locale === 'ckb-IQ');
  assert.equal(sorani.build.direction, 'rtl'); assert.equal(sorani.build.fallbackLocale, 'en-US');
  assert.match(sorani.build.fontId, /^fonts-[a-f0-9]{64}$/);
  return { format: 'kurdlove.language-binding-candidate.v1', task: 'C02', projectRef: PROJECT,
    adminOrigin: ADMIN_ORIGIN, publicOrigin: PUBLIC_ORIGIN, selectedLocale: 'ckb-IQ', languages,
    approval: false, deployment: false, activation: false, appRelease: null, adminConnection: null,
    recordedRegistryAt: registered.checkedAt,
    hosting: { adminDeployment: admin.http.deploymentId, workerVersion: worker.deployed.version },
    boundaries: ['Offline reconciliation of recorded evidence, not a fresh live registry read or approval.',
      'Only the selected locale is a deployment candidate; alternate locale metadata is not another endpoint.',
      'Database and native/resource text remain outside mobile pack delivery; no translation approval is inferred.',
      'Empty publicKey is deliberate while disabled; enabling requires a reviewed staging anon key.',
      'Re-read registry before installation; a changed mapping requires reconciliation, not silently replacing it.',
      'No product binding is modified. Separate installation, connections and hosted acceptance remain required.'] };
}

function prepareBinding(argv) {
  const out = outputPath(argv);
  assert.ok(out.startsWith(path.join(ROOT, 'tmp/c02-language-edge-runtime') + path.sep));
  assert.ok(!fs.existsSync(out), 'Use a new binding output directory');
  const runtime = load('rork-2026-main/expo/lib/i18n/languagePackRuntime.ts');
  const contract = load('packages/shared/src/languagePackContract.ts');
  const identity = syncBuildIdentity(true), catalogs = createDraftCatalogBundle();
  const inputs = INPUTS.map(file => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')));
  const candidate = createBinding(identity, catalogs, ...inputs, runtime.api, contract.api);
  const sourceFiles = [...new Set([...INPUTS, ...runtime.sources, ...contract.sources,
    'scripts/admin-language-binding.cjs', 'scripts/language-pack-build.cjs', 'scripts/admin-language-draft-catalog.cjs',
    'apps/web/app/admin/language-catalog.generated.json', 'apps/web/app/admin/language-export.generated.json',
    'rork-2026-main/expo/lib/i18n/language-pack-build.generated.json'])].sort();
  const sources = sourceFiles.map(file => ({ file, sha256: sha(fs.readFileSync(path.join(ROOT, file))) }));
  const bytes = JSON.stringify(candidate, null, 2) + '\n';
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'binding-candidate.json'), bytes, { flag: 'wx' });
  const receipt = { task: 'C02', status: 'DISABLED_BINDING_PREPARED', sources, sourceSha256: sha(JSON.stringify(sources)),
    artifact: { file: 'binding-candidate.json', bytes: Buffer.byteLength(bytes), sha256: sha(bytes) },
    locales: candidate.languages.map(row => ({ locale: row.locale, scope: row.build.scope, base: row.base,
      fontId: row.build.fontId, counts: row.counts })), recordedRegistryAt: candidate.recordedRegistryAt,
    approval: false, deployment: false, activation: false, appRelease: null, adminConnection: null };
  fs.writeFileSync(path.join(out, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  assert.equal(sha(fs.readFileSync(path.join(out, 'binding-candidate.json'))), receipt.artifact.sha256);
  return receipt;
}
module.exports = { createBinding, prepareBinding, load, INPUTS, ROOT, sha };
if (require.main === module) {
  try { console.log(JSON.stringify(prepareBinding(process.argv.slice(2)))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
