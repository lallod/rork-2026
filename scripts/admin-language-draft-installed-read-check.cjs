const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const { STAGING_REF, packageConnectionOptions } = require('./supabase-stage-chat-package.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { installationIdentity, registeredMigrations, readOnlyState, validateAfter } = require('./admin-language-draft-stage-install.cjs');
const ROOT = path.resolve(__dirname, '..');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

async function verifyClosed(db, before, expectedAfter, sql, check) {
  await check('Independent read-only snapshot matches the committed installation exactly', async () => {
    const observed = await readOnlyState(db);
    assert.deepEqual(observed, expectedAfter);
    validateAfter(before, observed, sql);
  });
  for (const role of ['anon', 'authenticated', 'service_role']) {
    for (const rpc of ['command', 'read']) {
      await check(`${role} cannot execute the ${rpc} RPC`, async () => {
        await db.query('begin isolation level repeatable read read only');
        try {
          await db.query(`set local role ${role}`);
          const state = (await db.query("select current_user as role,current_setting('transaction_read_only') as read_only")).rows[0];
          assert.deepEqual(state, { role, read_only: 'on' });
          const name = `public.admin_language_draft_${rpc}(jsonb)`;
          assert.equal((await db.query("select has_function_privilege(current_user,$1,'execute') as allowed", [name])).rows[0].allowed, false);
          // An empty payload cannot ask for a mutation even if an unexpected grant exists.
          await assert.rejects(() => db.query(`select public.admin_language_draft_${rpc}($1::jsonb)`, ['{}']), { code: '42501' });
        } finally {
          assert.equal((await db.query('rollback')).command, 'ROLLBACK');
        }
      });
    }
  }
  await check('Final read-only snapshot preserves installed state and every protected fingerprint', async () => {
    const observed = await readOnlyState(db);
    assert.deepEqual(observed, expectedAfter);
    validateAfter(before, observed, sql);
  });
}

async function main() {
  const args = process.argv.slice(2);
  assert.equal(args.length, 4); assert.equal(args[0], '--installed'); assert.equal(args[2], '--out');
  const directory = path.resolve(ROOT, args[1]), out = outputPath(args.slice(2));
  assert.ok(directory.startsWith(ROOT + path.sep)); assert.equal(fs.realpathSync(directory), directory);
  const read = name => {
    const file = path.join(directory, name);
    assert.equal(fs.realpathSync(file), file);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  };
  const before = read('before.json'), after = read('after.json'), receipt = read('receipt.json');
  const current = installationIdentity();
  assert.equal(receipt.status, 'INSTALLED_DISABLED_VERIFIED'); assert.equal(receipt.installationVerified, true);
  assert.deepEqual(receipt.identity, current.identity); assert.deepEqual(before.identity, current.identity);
  assert.equal(after.status, receipt.status); validateAfter(before.state, after.observed, current.sql);
  registeredMigrations(true, current.sql);
  loadLocalTargetContext({ allowedKeys: ['SUPABASE_TARGET_PROJECT_REF', 'SUPABASE_TARGET_DB_HOST', 'SUPABASE_TARGET_DB_CA_FILE'] });
  const options = packageConnectionOptions({ ...process.env,
    SUPABASE_TARGET_DB_CA_FILE: process.env.SUPABASE_TARGET_DB_CA_FILE || path.join(ROOT, 'tmp/certificates/supabase-prod-ca-2021.crt') });
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword(); assert.ok(password);
  const db = new Client({ ...options, password, application_name: 'kurdlove-c02-installed-read-check' });
  db.on('error', () => {});
  const results = [];
  const check = async (name, fn) => {
    try { await fn(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', code: error.code || 'ASSERTION_FAILED' }); throw error; }
  };
  let failure;
  try { await db.connect(); await verifyClosed(db, before.state, after.observed, current.sql, check); }
  catch (error) { failure = error; }
  finally { await db.end().catch(() => {}); }
  const report = { ok: !failure && results.length === 8, checkedAt: new Date().toISOString(), projectRef: STAGING_REF,
    scope: 'Independent read-only PostgreSQL snapshots and denied RPC execution under client roles; not real Auth/MFA/HTTP or hosted Edge acceptance',
    identity: current.identity, sourceSha256: hash(fs.readFileSync(__filename)),
    inputHashes: ['before.json', 'after.json', 'receipt.json'].map(file => ({ file, sha256: hash(fs.readFileSync(path.join(directory, file))) })),
    results, failureCode: failure?.code || (failure ? 'VERIFICATION_FAILED' : null),
    installationRepeated: false, accountsChanged: false, mfaChanged: false, featureActivated: false, productionChanged: false };
  outputPath(args.slice(2)); fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ok: report.ok, checks: results.length, failureCode: report.failureCode, out }));
  if (!report.ok) process.exitCode = 1;
}
module.exports = { verifyClosed };
if (require.main === module) main().catch(error => { console.error(error.code || 'C02_READ_ONLY_CHECK_REFUSED'); process.exitCode = 2; });
