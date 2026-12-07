const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { validateRun, validateFixture, ORIGIN } = require('./a06-stage-reaction-values-check.cjs');
const { validateRequest, readState, BUCKETS } = require('./a06-stage-content-file-access-check.cjs');
async function main() {
  const runId = process.argv[2]; assert.deepEqual(process.argv.slice(3), ['--confirm-cleanup']);
  assert.match(runId, /^[0-9a-f-]{36}$/); validateRun(process.env, ['--disposable-fixtures', '--confirm-cleanup']);
  const dir = path.join('tmp/a06-content-file-access', runId), record = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
  assert.equal(record.runId, runId); assert.equal(record.projectRef, STAGING_REF); assert.equal(record.task, 'A06');
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const secret = k => { const v = new Entry(k, STAGING_REF).getPassword(); assert.ok(v); return v; };
  const db = new Client({ ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase'), options: '-c default_transaction_read_only=off' });
  const s = { runId, anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role'), fixtures: [], files: record.files ?? [] };
  const result = { task: 'A06', runId, projectRef: STAGING_REF, cleanup: [] };
  const request = async (route, method, body) => {
    validateRequest(route, { method, token: s.service, body }, s);
    const r = await fetch(ORIGIN + route, { method, redirect: 'error', signal: AbortSignal.timeout(20000), headers: { apikey: s.service, Authorization: 'Bearer ' + s.service, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let data; try { data = await r.json(); } catch { data = null; }
    assert.ok(r.ok, 'Cleanup HTTP ' + r.status + ': ' + (data?.code ?? data?.error ?? data?.message ?? '')); return data;
  };
  await db.connect();
  try {
    for (const label of ['owner', 'actor']) {
      const f = { label, email: `a06-reaction-${label}-${runId}@qa.invalid` }; s.fixtures.push(f);
      const rows = (await db.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' purpose,a.raw_user_meta_data->>'run_id' run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1", [f.email])).rows;
      assert.ok(rows.length <= 1); if (!rows.length) { result.cleanup.push({ label, status: 'ALREADY_ABSENT' }); continue; }
      validateFixture(rows[0], f, runId); f.id = rows[0].id; f.cleanupValidated = true;
      await db.query('delete from public.posts where author_id=$1', [f.id]);
      await db.query('delete from public.stories where author_id=$1', [f.id]);
      await db.query('delete from public.events where organizer_id=$1', [f.id]);
      await db.query('delete from public.service_providers where owner_id=$1', [f.id]);
      await db.query("delete from public.payment_transactions where user_id=$1 and provider='a06_content_fixture' and metadata->>'runId'=$2", [f.id, runId]);
      await db.query("delete from public.user_legal_consents where user_id=$1 and client_platform='a06_content_fixture' and evidence='{\"fixture\":true}'::jsonb", [f.id]);
      for (const bucket of BUCKETS) {
        const prefixes = s.files.filter(x => x.ownerId === f.id && x.bucket === bucket).map(x => x.name);
        if (prefixes.length) await request('/storage/v1/object/' + bucket, 'DELETE', { prefixes });
      }
      await request('/auth/v1/admin/users/' + f.id, 'DELETE');
      const residue = (await db.query(`select (select count(*)::int from auth.users where id=$1) auth,
        (select count(*)::int from auth.sessions where user_id=$1) sessions,(select count(*)::int from public.profiles where user_id=$1) profiles,
        (select count(*)::int from public.media_assets where owner_id=$1) assets,(select count(*)::int from storage.objects where name=any($2::text[])) files`, [f.id, s.files.filter(x => x.ownerId === f.id).map(x => x.name)])).rows[0];
      assert.ok(Object.values(residue).every(n => n === 0)); result.cleanup.push({ label, status: 'PASS', residue });
    }
    const state = await readState(db); result.afterFingerprint = hash(JSON.stringify(state)); result.beforeFingerprint = record.beforeFingerprint;
    result.unchanged = result.afterFingerprint === record.beforeFingerprint;
    result.status = result.unchanged ? 'PASS' : 'FAIL';
    fs.writeFileSync(path.join(dir, 'cleanup-recovery.json'), JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result, null, 2)); assert.ok(result.unchanged);
  } finally { await db.end(); }
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
