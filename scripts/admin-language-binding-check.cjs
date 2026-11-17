const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const ts = require('typescript');
const { createBinding, prepareBinding, load, INPUTS, ROOT, sha } = require('./admin-language-binding.cjs');
const { syncBuildIdentity } = require('./language-pack-build.cjs');
const { createDraftCatalogBundle } = require('./admin-language-draft-catalog.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const checks = [], clone = value => JSON.parse(JSON.stringify(value));
async function check(name, run) { await run(); checks.push({ name, passed: true }); console.log('PASS ' + name); }
async function main() {
  const out = outputPath(process.argv.slice(2));
  const runtime = load('rork-2026-main/expo/lib/i18n/languagePackRuntime.ts');
  const contract = load('packages/shared/src/languagePackContract.ts');
  const edge = load('supabase/candidates/c02-language-release/edge.ts');
  const proxy = load('supabase/candidates/c02-language-release/publicProxy.ts');
  const adminClient = load('apps/web/app/admin/languageAdminClient.ts');
  const inputs = [syncBuildIdentity(true), createDraftCatalogBundle(),
    ...INPUTS.map(file => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')))];
  const create = values => createBinding(...values, runtime.api, contract.api);
  let binding;
  await check('Both actual catalogs reconcile with the existing mobile identity and recorded registry', () => {
    binding = create(inputs);
    assert.equal(binding.selectedLocale, 'ckb-IQ');
    for (const row of binding.languages) {
      assert.equal(row.counts.mobilePackSources, 4340); assert.equal(row.counts.recordedStagingEntries, 5574);
      assert.equal(row.counts.outsideMobilePack, 1234);
      assert.notEqual(row.base.mappingHash, inputs[1].locales.find(value => value.locale === row.locale).mappingHash);
    }
  });
  await check('Scope is derived by the actual mobile runtime, with environment and font isolation', () => {
    for (const row of binding.languages) {
      assert.equal(sha(row.scopeText), row.build.scope);
      const context = JSON.parse(row.scopeText);
      for (const key of ['environment', 'projectOrigin', 'publicOrigin', 'sourceHash', 'appVersion', 'locale', 'direction', 'fallbackLocale', 'fontId']) {
        assert.notEqual(sha(JSON.stringify({ ...context, [key]: 'changed' })), row.build.scope);
      }
    }
    assert.notEqual(binding.languages[0].build.scope, binding.languages[1].build.scope);
  });
  await check('Mismatched source, registry, host or active evidence is rejected', () => {
    const mutations = [x => x[0].sourceHash = '0'.repeat(64), x => x[0].sources.pop(),
      x => x[0].languages[1].direction = 'ltr', x => x[0].languages[1].fontId = 'System',
      x => x[2].http.origin = 'https://wrong.invalid', x => x[2].http.files[0].matched = false,
      x => x[2].projectRef = 'other', x => x[3].deployed.origin += '/path',
      x => x[3].deployed.activeLanguageDelivery = true, x => x[4].remote.gatePresent = true,
      x => x[4].after.registry[0].draft_enabled = true, x => x[4].after.registry[0].catalog_hash = '0'.repeat(64),
      x => x[4].after.registry[0].mapping_hash = 'bad', x => x[4].after.registry[0].entries = 1,
      x => x[4].after.registry[0].locale = 'en-US'];
    for (const mutate of mutations) { const values = clone(inputs); mutate(values); assert.throws(() => create(values)); }
  });
  await check('Real edge parser accepts candidate; disabled requests never read environment or open a pool', async () => {
    for (const row of binding.languages) {
      edge.api.parseLanguageEdgeConfig(row.edge);
      for (const purpose of ['release', 'delivery']) {
        const endpoint = edge.api.createLanguageEdgeEndpoint(purpose, row.edge,
          () => { throw Error('Environment read'); }, () => { throw Error('Pool opened'); });
        const response = await endpoint.handle(new Request(row.admin.releaseUrl + '/state', { method: 'POST', body: '{}' }));
        assert.equal(response.status, purpose === 'release' ? 503 : 404); await endpoint.close();
      }
    }
  });
  await check('Disabled public proxy makes zero upstream requests for all supported browser methods', async () => {
    for (const row of binding.languages) {
      const handle = proxy.api.createLanguagePublicProxy(row.proxy, () => { throw Error('Network called'); });
      for (const method of ['GET', 'HEAD', 'POST', 'OPTIONS']) {
        const response = await handle(new Request(binding.publicOrigin + '/', { method }));
        assert.equal(response.status, 404); assert.match(response.headers.get('cache-control'), /no-store/);
      }
    }
  });
  await check('Actual admin client validates extended catalog base and refuses disabled writes and release', async () => {
    for (const row of binding.languages) {
      const client = adminClient.api.createLanguageAdminClient(row.admin, {
        session: async () => ({ actorId: '00000000-0000-4000-8000-000000000001', token: 'local-fixture-only' }),
        journal: { getItem: () => null, setItem: () => { throw Error('Write attempted'); }, removeItem: () => {} },
        fetch: () => { throw Error('Network called'); },
      });
      await assert.rejects(client.write({}), /Draft writes are not enabled/);
      await assert.rejects(client.release({}), /release access are not enabled/); client.close();
    }
  });
  await check('Existing application and admin remain disconnected', () => {
    for (const [file, name] of [['rork-2026-main/expo/lib/i18n/languagePackRelease.ts', 'PINNED_LANGUAGE_RELEASE'],
      ['apps/web/app/admin/languageAdminDeployment.ts', 'APPROVED_LANGUAGE_ADMIN_DEPLOYMENT']]) {
      const source = ts.createSourceFile(file, fs.readFileSync(path.join(ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true);
      const declaration = source.statements.filter(ts.isVariableStatement).flatMap(row => [...row.declarationList.declarations])
        .find(row => row.name.getText(source) === name);
      assert.equal(declaration?.initializer?.kind, ts.SyntaxKind.NullKeyword);
    }
    assert.equal(binding.activation, false); assert.equal(binding.approval, false);
  });
  const artifactOut = path.join(ROOT, 'tmp/c02-language-edge-runtime', path.basename(out) + '-binding');
  let receipt;
  await check('Artifact write/readback is exact, cannot overwrite, and cannot target product folders', () => {
    receipt = prepareBinding(['--out', artifactOut]);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(artifactOut, 'binding-candidate.json'), 'utf8')), binding);
    assert.throws(() => prepareBinding(['--out', artifactOut]));
    assert.throws(() => prepareBinding(['--out', 'apps/web/binding-not-allowed']));
  });
  const observed = [...new Set([...runtime.sources, ...contract.sources, ...edge.sources, ...proxy.sources, ...adminClient.sources,
    'scripts/admin-language-binding.cjs', 'scripts/admin-language-binding-check.cjs'])].sort();
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'binding-results.json'), JSON.stringify({ task: 'C02', passed: true, checks,
    negativeCases: 15, artifactOut: path.relative(ROOT, artifactOut).replaceAll('\\', '/'), receipt,
    sourceHashes: observed.map(file => ({ file, sha256: sha(fs.readFileSync(path.join(ROOT, file))) })),
    boundary: 'Offline candidate only. No account, secret, database, endpoint or release changed; no live acceptance inferred.' }, null, 2) + '\n', { flag: 'wx' });
}
main().catch(error => { console.error(error); process.exitCode = 1; });
