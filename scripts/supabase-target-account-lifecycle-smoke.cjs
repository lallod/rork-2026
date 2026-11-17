const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

const STAGING = 'jajzwkfwuoxkvisvznet';
const PURPOSE = 'a05_account_lifecycle';
function validateTarget(env, args) {
  assert.equal(env.SUPABASE_TARGET_PROJECT_REF, STAGING, 'This probe is restricted to the existing staging project');
  assert.match(env.SUPABASE_TARGET_DB_HOST || '', /^aws-[a-z0-9-]+\.pooler\.supabase\.com$/);
  if (args.has('--worker-code')) assert.ok(args.has('--apply'), 'Worker code probe requires --apply');
  if (args.has('--browser')) {
    assert.ok(args.has('--apply'), 'Browser probe requires --apply');
    assert.ok(!args.has('--worker-code'), 'Browser and worker probes are separate journeys');
  }
  if (args.has('--apply')) {
    assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING, 'Explicit staging confirmation is required');
    assert.ok(args.has('--confirm-cleanup'), 'Disposable fixture cleanup must be confirmed');
  }
}

async function main() {
  loadLocalTargetContext();
  const args = new Set(process.argv.slice(2));
  validateTarget(process.env, args);
  const credential = service => {
    const value = new Entry(service, STAGING).getPassword();
    assert.ok(value, `Missing credential: ${service}`); return value;
  };
  const client = new Client({
    host: process.env.SUPABASE_TARGET_DB_HOST, port: 5432,
    user: `postgres.${STAGING}`, password: credential('kurdlove-supabase'), database: 'postgres',
    ssl: { rejectUnauthorized: true, ...(process.env.SUPABASE_TARGET_DB_CA_FILE
      ? { ca: fs.readFileSync(path.resolve(process.env.SUPABASE_TARGET_DB_CA_FILE), 'utf8') } : {}) },
    connectionTimeoutMillis: 20000, statement_timeout: 20000,
  });
  const runId = crypto.randomUUID(), fixtures = [], checks = [], cleanup = [];
  const report = { task: 'A05', projectRef: STAGING, runId, startedAt: new Date().toISOString(),
    mode: args.has('--apply') ? 'disposable-staging-write' : 'read-only', checks, cleanup,
    boundaries: [args.has('--browser') ? 'Rendered web app with real staging, not physical/native mobile evidence' : 'HTTP and database evidence, not a rendered mobile journey',
      'The deployed general deletion worker is never invoked; fixture teardown is not worker acceptance',
      'No admin, policy, deployment, schedule or production changes'] };
  const check = (name, condition) => { assert.ok(condition, name); checks.push({ name, status: 'PASS' }); };
  let phase = 'connect';
  await client.connect();
  try {
    await client.query('begin transaction read only');
    report.preflight = (await client.query(fs.readFileSync(path.join(__dirname, 'sql/a05-account-lifecycle-preflight.sql'), 'utf8'))).rows[0].preflight;
    await client.query('rollback');
    if (!args.has('--apply')) { console.log(JSON.stringify(report, null, 2)); return; }
    const anon = credential('kurdlove-supabase-anon'), service = credential('kurdlove-supabase-service-role');
    async function request(route, { method = 'GET', body, token = service, raw, expected = [200, 201, 204], headers = {} } = {}) {
      const response = await fetch(`https://${STAGING}.supabase.co${route}`, {
        method, signal: AbortSignal.timeout(20000), headers: { apikey: token === service ? service : anon,
          Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
        body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      });
      const text = await response.text(); let data; try { data = JSON.parse(text); } catch { data = null; }
      assert.ok(expected.includes(response.status), `${method} ${route.split('?')[0]} returned HTTP ${response.status}`);
      return { status: response.status, data };
    }
    const profileRead = (subject, token) => request(`/rest/v1/profiles?select=user_id,profile_visibility&user_id=eq.${subject.id}`, { token });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    try {
      phase = 'fixture-creation';
      for (const label of ['subject', 'observer']) {
        const fixture = { label, runId, email: `a05-${label}-${runId}@qa.invalid`, paths: [] }; fixtures.push(fixture);
        const password = crypto.randomBytes(32).toString('base64url') + '!9a';
        if (args.has('--browser')) fixture.password = password;
        const created = await request('/auth/v1/admin/users', { method: 'POST', body: { email: fixture.email,
          password, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: runId } } });
        fixture.id = created.data.id;
        assert.match(fixture.id, /^[0-9a-f-]{36}$/);
        await client.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user)
          values ($1,$2,$3,'member','active',false) on conflict (user_id) do update set status='active', deleted_at=null`,
        [fixture.id, fixture.email, `A05 QA ${label}`]);
        const session = await request('/auth/v1/token?grant_type=password', { method: 'POST', token: anon,
          body: { email: fixture.email, password } });
        check(`${label}: ordinary authenticated session`, session.data.user?.id === fixture.id && session.data.access_token);
        fixture.session = session.data;
      }
      const [subject, observer] = fixtures;
      phase = 'fixture-profile-and-media';
      const interests = (await client.query("select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3")).rows.map(row => row.label);
      assert.equal(interests.length, 3);
      await client.query(`update public.profiles set birthday='1997-04-12', gender='female', bio='A05 disposable profile biography',
        about='A05 disposable account used only for an isolated staging lifecycle check.', interests=$2,
        profile_completed_at=now(), completion_score=100, profile_visibility='everyone' where user_id=$1`, [subject.id, interests]);
      await client.query(`insert into public.user_locations(user_id,city,country,latitude,longitude,source)
        values ($1,'Oslo','Norway',59.9139,10.7522,'a05_staging_fixture') on conflict(user_id) do nothing`, [subject.id]);
      await client.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
        select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a05_staging_fixture',
          jsonb_build_object('fixture',true,'run_id',$2::text)
        from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [subject.id, runId]);
      for (const kind of ['original', 'card', 'avatar']) {
        const object = `${subject.id}/a05-${runId}/${kind}.png`; subject.paths.push(object);
        await request(`/storage/v1/object/profile-photos/${object}`, { method: 'POST', raw: png, headers: { 'Content-Type': 'image/png', 'x-upsert': 'false' } });
      }
      subject.mediaId = (await client.query(`insert into public.media_assets(owner_id,bucket,storage_path,mime_type,byte_size,status)
        values ($1,'profile-photos',$2,'image/png',$3,'approved') returning id`, [subject.id, subject.paths[0], png.length])).rows[0].id;
      for (const [index, kind] of ['card', 'avatar'].entries()) await client.query(`insert into public.media_variants(media_asset_id,kind,bucket,storage_path,mime_type,byte_size,pixel_width,pixel_height)
        values ($1,$2,'profile-photos',$3,'image/png',$4,1,1)`, [subject.mediaId, kind, subject.paths[index + 1], png.length]);
      await client.query(`insert into public.profile_photos(user_id,media_asset_id,storage_path,sort_order,is_primary,status)
        values ($1,$2,$3,0,true,'approved')`, [subject.id, subject.mediaId, subject.paths[0]]);
      await client.query("insert into public.push_devices(user_id,expo_push_token,platform) values ($1,$2,'a05-fixture')", [subject.id, `ExponentPushToken[a05-${runId}]`]);
      check('Visible baseline from a different ordinary account', (await profileRead(subject, observer.session.access_token)).data?.length === 1);

      if (args.has('--browser')) {
        phase = 'rendered-account-journey';
        report.browser = await require('./lib/account-lifecycle-browser-probe.cjs').runBrowserProbe({
          db: client, subject, observer, request, check,
          output: path.join(process.cwd(), 'tmp/a05-account-lifecycle', runId),
        });
      } else {
      phase = 'export';
      const payload = (await request('/rest/v1/rpc/export_my_data', { method: 'POST', body: {}, token: subject.session.access_token })).data;
      check('Export belongs to the initiating account', payload?.account?.user_id === subject.id && payload.schemaVersion === 1);
      check('Export excludes internal profile fields', !['role', 'synthetic_metadata', 'created_by_admin_id'].some(key => Object.hasOwn(payload.account, key)));
      check('Export includes own media metadata', payload.profile?.mediaAssets?.some(row => row.id === subject.mediaId));
      check('Export excludes observer identity and push token', !JSON.stringify(payload).includes(observer.id) && !JSON.stringify(payload).includes(`ExponentPushToken[a05-${runId}]`));
      const ledger = (await client.query('select status,completed_at from public.data_export_requests where id=$1 and user_id=$2', [payload.exportId, subject.id])).rows[0];
      check('Export audit row completed', ledger?.status === 'completed' && ledger.completed_at);
      const rate = await request('/rest/v1/rpc/export_my_data', { method: 'POST', body: {}, token: subject.session.access_token, expected: [400, 429] });
      check('Repeated export rejected by the export cooldown', JSON.stringify(rate.data).includes('15 minutes'));

      for (const visibility of ['none', 'everyone']) {
        phase = `visibility-${visibility}`;
        const write = await request('/rest/v1/user_settings?on_conflict=user_id&select=user_id,profile_visibility', {
          method: 'POST', token: subject.session.access_token, body: { user_id: subject.id, profile_visibility: visibility },
          headers: { Prefer: 'resolution=merge-duplicates,return=representation' } });
        check(`${visibility}: settings write acknowledged`, write.data?.[0]?.profile_visibility === visibility);
        check(`${visibility}: own profile readback matches`, (await profileRead(subject, subject.session.access_token)).data?.[0]?.profile_visibility === visibility);
        check(`${visibility}: observer visibility matches`, (await profileRead(subject, observer.session.access_token)).data?.length === (visibility === 'none' ? 0 : 1));
        const preserved = (await client.query(`select
          (select count(*)::int from public.media_assets where owner_id=$1) as assets,
          (select count(*)::int from public.media_variants where media_asset_id=$2) as variants,
          (select count(*)::int from storage.objects where bucket_id='profile-photos' and name=any($3::text[])) as files`, [subject.id, subject.mediaId, subject.paths])).rows[0];
        check(`${visibility}: photos and variants retained`, preserved.assets === 1 && preserved.variants === 2 && preserved.files === 3);
      }
      phase = 'self-service-deletion';
      const receipt = (await request('/functions/v1/delete-account-soft', { method: 'POST', body: {}, token: subject.session.access_token })).data?.data;
      subject.requestId = receipt?.requestId;
      check('Self-service deletion returns a queued receipt', receipt?.deleted === true && receipt.status === 'requested' && /^[0-9a-f-]{36}$/.test(receipt.requestId));
      check('Receipt distinguishes the future processing time', Date.parse(receipt.scheduledFor) > Date.parse(receipt.requestedAt));
      check('Deletion reports global session revocation', receipt.authSessionRevoked === true);
      const immediate = (await client.query(`select p.status,p.deleted_at,p.profile_visibility,r.status as queue_status,r.metadata,
        (select bool_and(disabled_at is not null) from public.push_devices where user_id=$1) as push_disabled,
        (select count(*)::int from auth.sessions where user_id=$1) as sessions
        from public.profiles p join public.account_deletion_requests r on r.user_id=p.user_id where p.user_id=$1 and r.id=$2`, [subject.id, subject.requestId])).rows[0];
      check('Profile closed and public visibility removed', immediate?.status === 'deleted' && immediate.deleted_at && immediate.profile_visibility === 'none');
      check('Queue is self-service and not falsely completed', immediate.queue_status === 'requested' && immediate.metadata?.source === 'self_service');
      check('Push devices disabled and auth sessions revoked', immediate.push_disabled === true && immediate.sessions === 0);
      check('Observer cannot read the closed profile', (await profileRead(subject, observer.session.access_token)).data?.length === 0);
      await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', token: anon, body: { refresh_token: subject.session.refresh_token }, expected: [400, 401, 403] });
      check('Old refresh token rejected', true);
      const pending = (await client.query(`select
        exists(select 1 from auth.users where id=$1) as identity_retained,
        (select count(*)::int from storage.objects where bucket_id='profile-photos' and name=any($2::text[])) as files`, [subject.id, subject.paths])).rows[0];
      check('Queued request is not misreported as hard deletion', pending.identity_retained && pending.files === 3);
      if (args.has('--worker-code')) {
        phase = 'worker-control-fixture';
        const controlPath = `${observer.id}/a05-${runId}/control.png`; observer.paths.push(controlPath);
        await request(`/storage/v1/object/profile-photos/${controlPath}`, { method: 'POST', raw: png, headers: { 'Content-Type': 'image/png', 'x-upsert': 'false' } });
        observer.mediaId = (await client.query(`insert into public.media_assets(owner_id,bucket,storage_path,mime_type,byte_size,status)
          values ($1,'profile-photos',$2,'image/png',$3,'approved') returning id`, [observer.id, controlPath, png.length])).rows[0].id;
        phase = 'bounded-worker-code';
        report.worker = await require('./lib/account-deletion-worker-probe.cjs').runBoundedWorkerProbe({ db: client, service, fixture: subject, observer, check });
      }
      }
    } catch (error) {
      report.failure = { phase, message: error.message }; process.exitCode = 1;
    } finally {
      // Teardown is restricted to freshly generated identities and exact paths.
      // It intentionally does not process the shared deletion queue.
      for (const fixture of fixtures) {
        try {
          const owned = (await client.query(`select id from auth.users where email=$1 and raw_user_meta_data->>'purpose'=$2
            and raw_user_meta_data->>'run_id'=$3`, [fixture.email, PURPOSE, runId])).rows;
          assert.ok(owned.length <= 1, 'Ambiguous disposable identity');
          const id = owned[0]?.id ?? fixture.id;
          if (!id) { cleanup.push({ label: fixture.label, status: 'NOT_CREATED' }); continue; }
          if (owned.length) {
            assert.ok(!fixture.id || id === fixture.id, 'Disposable identity changed');
            if (fixture.paths.length) await request('/storage/v1/object/profile-photos', { method: 'DELETE', body: { prefixes: fixture.paths } });
            await request(`/auth/v1/admin/users/${id}`, { method: 'DELETE' });
          }
          const residue = (await client.query(`select
            (select count(*)::int from auth.users where id=$1) as auth,
            (select count(*)::int from public.profiles where user_id=$1) as profiles,
            (select count(*)::int from public.media_assets where owner_id=$1) as assets,
            (select count(*)::int from public.media_variants where media_asset_id=$2) as variants,
            (select count(*)::int from public.push_devices where user_id=$1) as push,
            (select count(*)::int from storage.objects where bucket_id='profile-photos' and name=any($3::text[])) as files`, [id, fixture.mediaId ?? null, fixture.paths])).rows[0];
          assert.ok(Object.values(residue).every(value => value === 0), 'Disposable residue remains');
          cleanup.push({ label: fixture.label, status: 'PASS', residue });
        } catch (error) { cleanup.push({ label: fixture.label, status: 'FAIL', message: error.message }); process.exitCode = 1; }
      }
    }
    report.status = report.failure || cleanup.some(item => item.status === 'FAIL') ? 'FAIL' : 'PASS';
    report.finishedAt = new Date().toISOString();
    const directory = path.join(process.cwd(), 'tmp/a05-account-lifecycle', runId); fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ ...report, evidence: path.relative(process.cwd(), path.join(directory, 'results.json')) }, null, 2));
  } finally { await client.query('rollback').catch(() => undefined); await client.end(); }
}
module.exports = { validateTarget };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
