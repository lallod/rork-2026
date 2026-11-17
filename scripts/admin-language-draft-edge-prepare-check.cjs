const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { assessRemote, buildEdgePackage, deploymentCommands, prepareOutput, parseInventory, SLUGS, GATE } = require('./admin-language-draft-edge-prepare.cjs');
const { buildBundle } = require('./admin-language-draft-stage-bundle.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { STAGING_REF } = require('./supabase-stage-chat-package.cjs');
const results = [];
const check = (name, run) => { run(); results.push({ name, status: 'PASS' }); };
function main(argv) {
  const out = argv.length ? outputPath(argv) : null;
  const original = buildBundle(), derived = buildEdgePackage();
  const fn = { slug: 'existing', name: 'existing', id: 'retained-id', status: 'ACTIVE', version: 2,
    verify_jwt: true, ezbr_sha256: '1'.repeat(64), updated_at: 12345 };
  const secret = { name: 'OTHER_SECRET', value: 'never-store-this' };
  check('Only CLI config changes; exact source bytes and original package identity retained', () => {
    assert.equal(derived.manifest.baseArtifactsSha256, original.manifest.artifactsSha256);
    assert.deepEqual(buildEdgePackage().manifest, derived.manifest);
    for (const [file, bytes] of derived.files) if (file !== 'supabase/config.toml') assert.deepEqual(bytes, original.files.get(file));
    assert.ok([...derived.files.keys()].every(file => !file.endsWith('.sql') && !file.includes('.env')));
    assert.equal(derived.manifest.deploymentApproved, false);
    assert.equal(derived.manifest.deploymentPerformed, false);
    assert.equal(derived.manifest.runtimeGateEnabled, false);
  });
  check('Exactly two staging selections keep JWT and explicitly include their frozen lock files', () => {
    const config = derived.files.get('supabase/config.toml').toString();
    assert.equal((config.match(/enabled = true/g) || []).length, 2);
    assert.equal((config.match(/verify_jwt = true/g) || []).length, 2);
    assert.ok(config.includes(`project_id = "${STAGING_REF}"`));
    for (const slug of SLUGS) {
      assert.ok(config.includes(`static_files = ["./functions/${slug}/deno.lock"]`));
      const prefix = `supabase/functions/${slug}/`;
      assert.equal(JSON.parse(derived.files.get(prefix + 'deno.lock')).version, '5');
      assert.equal(JSON.parse(derived.files.get(prefix + 'deno.json')).lock.frozen, true);
    }
  });
  check('Explicit single-function commands never deploy all, prune, disable JWT or mutate secrets/database', () => {
    const commands = deploymentCommands('isolated-workdir');
    assert.deepEqual(commands, SLUGS.map(slug => ['functions', 'deploy', slug, '--project-ref', STAGING_REF, '--use-api', '--workdir', 'isolated-workdir']));
  });
  check('Remote metadata fingerprint is deterministic and retains each existing function', () => {
    const other = { ...fn, name: 'other', slug: 'other' };
    assert.deepEqual(assessRemote([fn, other], [secret]), assessRemote([other, fn], [secret]));
    assert.equal(assessRemote([fn], [secret]).functions[0].ezbr_sha256, fn.ezbr_sha256);
  });
  check('Both candidate slug and candidate name collisions stop before package output', () => {
    for (const slug of SLUGS) {
      assert.throws(() => assessRemote([{ ...fn, slug }], [secret]), /already exists/);
      assert.throws(() => assessRemote([{ ...fn, name: slug }], [secret]), /already exists/);
    }
  });
  check('Existing gate is rejected regardless of its apparent value; never changed automatically', () => {
    for (const value of ['true', 'false', '', null]) assert.throws(() => assessRemote([fn], [{ name: GATE, value }]), /gate exists/);
  });
  check('Missing, empty and duplicate metadata cannot pass as a complete preflight', () => {
    for (const fns of [null, [], [fn, fn], [{ ...fn, verify_jwt: undefined }], [{ ...fn, ezbr_sha256: '' }]])
      assert.throws(() => assessRemote(fns, [secret]));
    for (const secrets of [null, [], [secret, secret], [{}]]) assert.throws(() => assessRemote([fn], secrets));
  });
  check('Evidence does not contain secret values or individual secret digests', () => {
    const report = assessRemote([fn], [secret]);
    assert.ok(!JSON.stringify(report).includes(secret.value));
    assert.ok(!JSON.stringify(report).includes(secret.name));
    assert.equal(report.secretCount, 1);
    assert.equal(report.candidateGatePresent, false);
  });
  check('Malformed CLI JSON never exposes response content in errors or their cause', () => {
    const marker = 'TESTSECRET';
    let unsafeMessage = '';
    try { JSON.parse(marker); } catch (error) { unsafeMessage = error.message; }
    assert.ok(unsafeMessage.includes(marker), 'The original parser-output exposure must be reproducible');
    for (const text of [marker, '', '{', JSON.stringify([secret]).slice(0, -2), JSON.stringify([secret]) + marker]) {
      assert.throws(() => parseInventory(text), error => {
        assert.equal(error.message, 'Supabase metadata was not valid JSON; no deployment attempted');
        assert.equal(error.cause, undefined);
        assert.ok(!error.stack.includes(marker) && !error.stack.includes(secret.value));
        return true;
      });
    }
    assert.deepEqual(parseInventory(JSON.stringify([fn])), [fn]);
    assert.deepEqual(parseInventory(JSON.stringify([secret])), [secret]);
  });
  check('Only a new isolated local directory is accepted; apply/deploy and existing paths rejected', () => {
    prepareOutput(['--out', 'tmp/c02-language-edge-package/unused-check-destination']);
    for (const argv of [['--out', 'supabase/functions/test'], ['--out', 'tmp/c02-language-stage-package/existing'],
      ['--out', '../outside'], ['--out', 'PLAN.md'], ['--deploy', 'now'], ['--out', 'tmp/c02-language-edge-package/new', '--apply']])
      assert.throws(() => prepareOutput(argv));
  });
  const report = { ok: true, scope: 'Local preparation guards only; no network or deploy.', checks: results };
  if (out) {
    outputPath(argv); fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify({ ok: true, checks: results.length }));
}
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; } }
