const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const RUNS = ['5c641ba1-112c-4ce5-ac8e-f365f27cc9b6', '3047e468-6f6e-43bb-b0fd-e3ff719bce53'];

function validateRecovery(env, args, reports) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--confirmed-fixture-residue']);
  assert.equal(reports.length, RUNS.length);
  for (const [index, report] of reports.entries()) {
    assert.equal(report.runId, RUNS[index]); assert.equal(report.projectRef, STAGING_REF);
    assert.equal(report.fixtures.length, 3); assert.equal(report.cleanup.length, 3);
    assert.ok(report.cleanup.every((row) => row.status === 'PASS'));
    assert.deepEqual(report.fixtures.map((row) => row.label), ['sender', 'recipient', 'outsider']);
    assert.ok(report.fixtures.every((row) => /^[0-9a-f-]{36}$/.test(row.id)));
  }
}
async function main() {
  const reports = RUNS.map((run) => JSON.parse(fs.readFileSync(path.join('tmp/a06-attachments', run, 'results.json'), 'utf8')));
  validateRecovery(process.env, process.argv.slice(2), reports);
  const { Client } = require('pg'); const { Entry } = require('@napi-rs/keyring');
  const db = new Client({ ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() });
  const ids = reports.flatMap((report) => report.fixtures.map((row) => row.id)); assert.equal(new Set(ids).size, 6);
  const receipt = { task: 'A06', projectRef: STAGING_REF, runIds: RUNS, checkedAt: new Date().toISOString(), sourceSha256: hash(fs.readFileSync(__filename)) };
  await db.connect();
  try {
    await db.query('begin read write'); await db.query("set local statement_timeout='10s'");
    assert.equal((await db.query('select count(*)::int as n from auth.users where id=any($1)', [ids])).rows[0].n, 0);
    const selected = (await db.query(`select id,user_id,client_platform,evidence from public.user_legal_consents
      where subject_hash in (select encode(extensions.digest(id::text,'sha256'),'hex') from unnest($1::uuid[]) as fixture(id)) for update`, [ids])).rows;
    assert.ok(selected.length <= 60 && selected.every((row) => row.user_id === null && row.client_platform === 'a06_attachment'
      && JSON.stringify(row.evidence) === '{"fixture":true}'));
    const deleted = await db.query('delete from public.user_legal_consents where id=any($1::uuid[])', [selected.map((row) => row.id)]);
    assert.equal(deleted.rowCount, selected.length); receipt.removedFixtureConsentRows = deleted.rowCount;
    await db.query('commit');
    const residue = (await db.query(`select
      (select count(*)::int from auth.users where id=any($1::uuid[])) as auth,
      (select count(*)::int from public.profiles where user_id=any($1::uuid[])) as profiles,
      (select count(*)::int from public.media_assets where owner_id=any($1::uuid[])) as assets,
      (select count(*)::int from public.messages where sender_id=any($1::uuid[])) as messages,
      (select count(*)::int from public.user_legal_consents where subject_hash in
        (select encode(extensions.digest(id::text,'sha256'),'hex') from unnest($1::uuid[]) as fixture(id))) as consents,
      (select count(*)::int from storage.objects where bucket_id in ('message-media','reports-media') and name=any($2::text[])) as files`,
    [ids, reports.flatMap((report) => report.files.map((file) => file.name))])).rows[0];
    assert.ok(Object.values(residue).every((count) => count === 0)); receipt.residue = residue; receipt.status = 'PASS';
    fs.writeFileSync('tmp/a06-attachments/cleanup-final.json', JSON.stringify(receipt, null, 2) + '\n');
    console.log(JSON.stringify(receipt, null, 2));
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
}
module.exports = { RUNS, validateRecovery };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
