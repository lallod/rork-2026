const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');

const PURPOSE = 'a06_chat_contract';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RPCS = new Set(['send_beta_synthetic_profile_message', 'send_beta_synthetic_profile_message_v2',
  'beta_synthetic_profile_message_page', 'beta_synthetic_profile_messages', 'set_beta_synthetic_profile_interaction']);

function validateRun(env, args) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF, 'Explicit staging confirmation required');
  assert.deepEqual(args, ['--disposable-fixtures', '--confirm-cleanup']);
}

function validateFixture(row, fixture, runId) {
  assert.ok(UUID.test(runId) && UUID.test(row.id));
  assert.equal(row.email, fixture.email);
  assert.equal(row.purpose, PURPOSE);
  assert.equal(row.run_id, runId);
  assert.ok(!fixture.id || row.id === fixture.id, 'Fixture identity changed');
  assert.ok(!row.role || row.role === 'member', 'Never delete an administrator');
}

function validateRequest(route, { method, token, body }, { anon, service, fixtures, runId }) {
  const url = new URL(route, `https://${STAGING_REF}.supabase.co`);
  assert.equal(url.origin, `https://${STAGING_REF}.supabase.co`);
  assert.ok(route.startsWith('/') && !route.startsWith('//'));
  if (token === service) {
    if (route === '/auth/v1/admin/users' && method === 'POST') {
      assert.ok(fixtures.some((fixture) => fixture.email === body.email));
      assert.equal(body.user_metadata?.purpose, PURPOSE);
      assert.equal(body.user_metadata?.run_id, runId);
      assert.equal(body.email_confirm, true);
      return;
    }
    const id = route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    assert.ok(method === 'DELETE' && UUID.test(id || '') && fixtures.some((fixture) => fixture.id === id && fixture.cleanupValidated),
      'Service access is limited to freshly created and revalidated fixture identities');
    return;
  }
  if (route === '/auth/v1/token?grant_type=password') {
    assert.equal(token, anon);
    assert.equal(method, 'POST');
    assert.ok(fixtures.some((fixture) => fixture.email === body.email));
    return;
  }
  assert.ok(token === anon || fixtures.some((fixture) => fixture.token === token), 'Only known ordinary sessions');
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    assert.equal(method, 'POST');
    assert.ok(RPCS.has(url.pathname.slice('/rest/v1/rpc/'.length)), 'Unapproved RPC');
  } else {
    assert.equal(url.pathname, '/rest/v1/beta_synthetic_profile_messages');
    assert.ok(['GET', 'POST', 'PATCH', 'DELETE'].includes(method));
  }
}

async function setOrdinaryRole(client, userId) {
  assert.ok(UUID.test(userId));
  await client.query('begin read write');
  await client.query("set local statement_timeout = '10s'");
  await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role','authenticated',true)",
    [JSON.stringify({ role: 'authenticated', sub: userId }), userId]);
  await client.query('set local role authenticated');
  const row = (await client.query('select current_user as role,auth.uid() as id,public.is_admin() as admin,pg_backend_pid() as pid')).rows[0];
  assert.equal(row.role, 'authenticated'); assert.equal(row.id, userId); assert.equal(row.admin, false);
  return row.pid;
}

async function race({ options, observer, userId, target, mode, check }) {
  const { Client } = require('pg');
  const first = new Client(options), second = new Client(options);
  const attempt = crypto.randomUUID();
  const body = `A06 ${mode}`;
  const query = 'select public.send_beta_synthetic_profile_message_v2(profile_id_value=>$1,body_value=>$2,client_message_id_value=>$3) as receipt';
  let pending;
  try {
    await first.connect(); await second.connect();
    const pidA = await setOrdinaryRole(first, userId), pidB = await setOrdinaryRole(second, userId);
    check(`${mode}: independent ordinary-role PostgreSQL sessions`, pidA !== pidB);
    const receiptA = (await first.query(query, [target, body, attempt])).rows[0].receipt;
    pending = second.query(query, [target, mode === 'conflicting-content' ? `${body} changed` : body, attempt])
      .then((value) => ({ value }), (error) => ({ error }));
    let waiting = false;
    for (let index = 0; index < 60; index++) {
      const blockers = (await observer.query('select pg_blocking_pids($1) as blockers', [pidB])).rows[0].blockers;
      if (blockers.includes(pidA)) { waiting = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    check(`${mode}: second send really waits on the first transaction`, waiting);
    await first.query(mode === 'winner-rollback' ? 'rollback' : 'commit');
    const reply = await pending;
    if (mode === 'conflicting-content') {
      check(`${mode}: conflicting retry denied after concurrent commit`, reply.error?.code === '22023');
      await second.query('rollback');
    } else {
      assert.ifError(reply.error);
      const receiptB = reply.value.rows[0].receipt;
      check(`${mode}: exact attempt receipt`, receiptB.clientMessageId === attempt
        && receiptB.senderId === userId && receiptB.recipientId === target && receiptB.text === body);
      check(`${mode}: winning identity is correct`, mode === 'winner-rollback' ? receiptB.id !== receiptA.id : receiptB.id === receiptA.id);
      await second.query('commit');
    }
    const rows = (await observer.query('select id,body from public.beta_synthetic_profile_messages where sender_id=$1 and client_message_id=$2', [userId, attempt])).rows;
    check(`${mode}: exactly one committed row with original content`, rows.length === 1 && rows[0].body === body);
  } finally {
    await first.query('rollback').catch(() => undefined);
    if (pending) await pending;
    await second.query('rollback').catch(() => undefined);
    await first.end(); await second.end();
  }
}

async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const credential = (service) => { const value = new Entry(service, STAGING_REF).getPassword(); assert.ok(value, `Missing ${service}`); return value; };
  const options = { ...packageConnectionOptions(process.env), password: credential('kurdlove-supabase') };
  const anon = credential('kurdlove-supabase-anon'), service = credential('kurdlove-supabase-service-role');
  const setup = new Client({ ...options, options: '-c default_transaction_read_only=off' });
  const observer = new Client(options);
  const runId = crypto.randomUUID(), fixtures = [], checks = [], cleanup = [];
  const directory = path.join(process.cwd(), 'tmp/a06-chat-contract', runId);
  fs.mkdirSync(directory, { recursive: true });
  const report = { task: 'A06', runId, projectRef: STAGING_REF, startedAt: new Date().toISOString(), checks, cleanup,
    scope: ['Two new hidden ordinary accounts; no existing account/admin is edited.',
      'Message send/read checks use ordinary JWTs against real PostgREST; race tests use separate PostgreSQL sessions with ordinary role and claims.',
      '605 historical rows are setup fixtures, not 605 simulated user sends.',
      'No browser/native UI, storage object signing, report/reaction contracts, worker or schedule is tested here.'] };
  const saveReport = () => fs.writeFileSync(path.join(directory, 'results.json'), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  const check = (name, ok) => { checks.push({ name, status: ok ? 'PASS' : 'FAIL' }); assert.ok(ok, name); };
  const request = async (route, { method = 'GET', token, body, expected = [200, 201, 204] } = {}) => {
    validateRequest(route, { method, token, body }, { anon, service, fixtures, runId });
    const response = await fetch(`https://${STAGING_REF}.supabase.co${route}`, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { apikey: token === service ? service : anon, Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text(); let data; try { data = JSON.parse(text); } catch { data = null; }
    assert.ok(expected.includes(response.status), `${method} ${route.split('?')[0]} returned HTTP ${response.status}, code ${data?.code ?? 'unknown'}`);
    return { status: response.status, data };
  };
  const rpc = async (who, name, body, expected) => (await request(`/rest/v1/rpc/${name}`, {
    method: 'POST', token: who?.token ?? anon, body, expected,
  })).data;
  let phase = 'connect', targetRows = [];
  saveReport();
  await setup.connect(); await observer.connect();
  try {
    phase = 'target-selection';
    targetRows = (await observer.query(`select profile.id,md5(to_jsonb(profile)::text) as fingerprint
      from public.beta_synthetic_profiles profile
      join public.beta_synthetic_pool_settings settings on settings.singleton=true and settings.enabled=true
      where profile.status='available' and exists (
        select 1 from public.synthetic_photo_pool photo where photo.identity_key=profile.photo_identity_key
          and photo.image_slot between 0 and 3 and photo.status='available' and photo.deleted_at is null
          and nullif(trim(photo.external_url),'') is not null
        group by photo.identity_key having count(*)=4 and count(distinct photo.image_slot)=4
      ) order by profile.id limit 2`)).rows;
    assert.equal(targetRows.length, 2, 'Two existing visible AI targets required; do not modify existing targets');
    report.targetIds = targetRows.map((entry) => entry.id);
    const [target, otherTarget] = report.targetIds;
    phase = 'fixture-creation';
    for (const label of ['sender', 'observer']) {
      const fixture = { label, email: `a06-${label}-${runId}@qa.invalid` }; fixtures.push(fixture);
      report.fixtures = fixtures.map(({ label, id }) => ({ label, id })); saveReport();
      const password = crypto.randomBytes(32).toString('base64url') + '!a9';
      const created = await request('/auth/v1/admin/users', { method: 'POST', token: service,
        body: { email: fixture.email, password, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: runId } } });
      fixture.id = created.data.id; assert.ok(UUID.test(fixture.id));
      report.fixtures = fixtures.map(({ label, id }) => ({ label, id })); saveReport();
      await setup.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,$3,'member','active',false,'none',now(),100)
        on conflict(user_id) do update set role='member',status='active',is_synthetic_user=false,is_internal_test_account=false,
          deleted_at=null,profile_visibility='none',profile_completed_at=now(),completion_score=100`, [fixture.id, fixture.email, `A06 QA ${label}`]);
      const session = (await request('/auth/v1/token?grant_type=password', { method: 'POST', token: anon, body: { email: fixture.email, password } })).data;
      fixture.token = session.access_token;
      check(`${label}: real ordinary authenticated session`, session.user?.id === fixture.id && typeof fixture.token === 'string');
      const row = (await observer.query('select role,profile_visibility,public.is_real_active_profile(user_id) as eligible from public.profiles where user_id=$1', [fixture.id])).rows[0];
      check(`${label}: hidden member fixture eligible for real-user RPCs`, row?.role === 'member' && row.profile_visibility === 'none' && row.eligible);
    }
    const [a, b] = fixtures;
    const send = (who, values, expected) => rpc(who, 'send_beta_synthetic_profile_message_v2',
      { profile_id_value: target, ...values }, expected);
    const page = (who, values = {}, expected) => rpc(who, 'beta_synthetic_profile_message_page',
      { profile_id_value: target, ...values }, expected);

    phase = 'ordinary-jwt-send';
    for (const name of ['send_beta_synthetic_profile_message_v2', 'beta_synthetic_profile_message_page']) {
      const denied = await rpc(null, name, { profile_id_value: target, ...(name.startsWith('send') ? { body_value: 'denied', client_message_id_value: crypto.randomUUID() } : {}) }, [401, 403]);
      check(`${name}: anonymous execution denied`, denied?.code === '42501');
    }
    const attempt = crypto.randomUUID(), payload = { body_value: '  A06 retry receipt  ', message_type_value: ' TEXT ', client_message_id_value: attempt };
    const first = await send(a, payload);
    check('Send returns exact sender/recipient/attempt and normalized content', UUID.test(first?.id)
      && first.clientMessageId === attempt && first.senderId === a.id && first.recipientId === target
      && first.text === 'A06 retry receipt' && first.type === 'text' && first.sourceActivityId === null);
    check('Matching HTTP retry returns the same receipt', JSON.stringify(await send(a, payload)) === JSON.stringify(first));
    for (const changed of [{ body_value: 'other content' }, { profile_id_value: otherTarget }]) {
      const denied = await send(a, { ...payload, ...changed }, [400]);
      check(`Retry content mismatch rejected: ${Object.keys(changed)[0]}`, denied?.code === '22023');
    }
    const secondUser = await send(b, { body_value: 'A06 separate sender', client_message_id_value: attempt });
    check('Attempt IDs are independently scoped to each sender', secondUser.id !== first.id && secondUser.senderId === b.id);
    const missing = await send(a, { body_value: 'missing attempt' }, [400]);
    check('V2 refuses a missing client attempt ID', missing?.code === '22023');
    const legacy = await rpc(a, 'send_beta_synthetic_profile_message', { profile_id_value: target, body_value: 'A06 legacy caller' });
    check('Legacy signature still works and returns a receipt', UUID.test(legacy?.clientMessageId) && legacy.senderId === a.id);
    const missingSource = await send(a, { body_value: 'unknown source', source_activity_id_value: crypto.randomUUID(), client_message_id_value: crypto.randomUUID() }, [400]);
    check('Unavailable source activity rejected', missingSource?.code === '22023');
    const foreignMedia = (await setup.query(`insert into public.media_assets(owner_id,bucket,storage_path,mime_type,byte_size,status)
      values($1,'message-media',$2,'image/png',1,'approved') returning id`, [b.id, `${b.id}/a06-${runId}/metadata-only.png`])).rows[0].id;
    const deniedMedia = await send(a, { body_value: 'foreign media', media_asset_id_value: foreignMedia, client_message_id_value: crypto.randomUUID() }, [400]);
    check('Another sender media asset ID is rejected', deniedMedia?.code === '22023');
    const deletedPayload = { body_value: 'A06 deleted receipt', client_message_id_value: crypto.randomUUID() };
    const deleted = await send(a, deletedPayload);
    await setup.query('update public.beta_synthetic_profile_messages set deleted_at=now() where id=$1 and sender_id=$2', [deleted.id, a.id]);
    check('Retry cannot resurrect a deleted attempt', (await send(a, deletedPayload, [400]))?.code === '22023');

    phase = 'blocking-and-account-gate';
    await rpc(a, 'set_beta_synthetic_profile_interaction', { profile_id_value: target, interaction_type_value: 'block', enabled_value: true });
    check('Blocked target refuses new send', (await send(a, { body_value: 'blocked', client_message_id_value: crypto.randomUUID() }, [403]))?.code === '42501');
    check('Blocked target also refuses replay receipt', (await send(a, payload, [403]))?.code === '42501');
    check('Own block does not block the other account', (await send(b, { body_value: 'A06 unaffected observer', client_message_id_value: crypto.randomUUID() }))?.senderId === b.id);
    await rpc(a, 'set_beta_synthetic_profile_interaction', { profile_id_value: target, interaction_type_value: 'block', enabled_value: false });
    check('Unblock restores the original receipt', (await send(a, payload))?.id === first.id);
    await setup.query('update public.profiles set profile_completed_at=null where user_id=$1', [a.id]);
    check('Incomplete profile cannot send', (await send(a, { body_value: 'incomplete', client_message_id_value: crypto.randomUUID() }, [400]))?.code === 'P0001');
    check('Incomplete profile cannot read history', (await page(a, {}, [400]))?.code === 'P0001');
    await setup.query('update public.profiles set profile_completed_at=now(),completion_score=100 where user_id=$1', [a.id]);

    phase = 'real-database-concurrency';
    for (const mode of ['matching-content', 'conflicting-content', 'winner-rollback']) {
      await race({ options, observer, userId: a.id, target, mode, check });
    }

    phase = 'history-over-500';
    const baseTime = new Date(Date.now() - 86400000).toISOString();
    await setup.query(`insert into public.beta_synthetic_profile_messages(profile_id,sender_id,body,client_message_id,created_at)
      select $1,$2,'A06 history ' || value::text,gen_random_uuid(),$3::timestamptz from generate_series(1,605) value`, [target, a.id, baseTime]);
    const expected = (await observer.query('select id,created_at from public.beta_synthetic_profile_messages where sender_id=$1 and profile_id=$2 and deleted_at is null order by created_at,id', [a.id, target])).rows;
    check('Independent history oracle contains more than 500 rows', expected.length > 500);
    const pages = []; let cursor = {}, hasMore = true, size = 0;
    while (hasMore) {
      assert.ok(pages.length < 10, 'History pagination did not terminate');
      const response = await page(a, cursor);
      assert.ok(Array.isArray(response.messages) && typeof response.hasMore === 'boolean');
      assert.ok(response.messages.length > 0 && response.messages.length <= 200);
      check(`History page ${pages.length + 1}: only requested sender/target`, response.messages.every((item) => item.senderId === a.id && item.recipientId === target));
      const oldest = response.messages[0];
      cursor = { before_created_at_value: oldest.createdAt, before_message_id_value: oldest.id };
      pages.push(response.messages); size += response.messages.length; hasMore = response.hasMore;
    }
    const actualIds = pages.reverse().flat().map((item) => item.id);
    check('Every historical message appears once in exact database order', JSON.stringify(actualIds) === JSON.stringify(expected.map((item) => item.id)) && new Set(actualIds).size === expected.length);
    report.history = { seededTiedTimestampRows: 605, totalOwnRows: expected.length, pages: pages.length, returnedRows: size };
    const oldest = expected[0];
    const exact = await page(a, { message_id_value: oldest.id });
    check('Exact lookup finds the oldest message beyond the former 500 limit', exact.messages?.length === 1 && exact.messages[0].id === oldest.id && exact.hasMore === false);
    const foreign = await page(b, { message_id_value: oldest.id });
    check('Other account cannot resolve an exact foreign message', foreign.messages?.length === 0 && foreign.hasMore === false);
    const otherHistory = await page(b);
    check('Observer history contains only its own two messages', otherHistory.messages?.length === 2 && otherHistory.messages.every((item) => item.senderId === b.id));
    check('Deleted row is absent from exact history lookup', (await page(a, { message_id_value: deleted.id })).messages?.length === 0);
    check('Oversized result limit is capped at 200', (await page(a, { result_limit: 10000 })).messages?.length === 200);
    check('Zero result limit is bounded to one', (await page(a, { result_limit: 0 })).messages?.length === 1);
    for (const [label, value] of [
      ['timestamp without ID', { before_created_at_value: baseTime }],
      ['ID without timestamp', { before_message_id_value: oldest.id }],
      ['exact with cursor', { message_id_value: oldest.id, before_created_at_value: baseTime, before_message_id_value: oldest.id }],
      ['infinite timestamp', { before_created_at_value: 'infinity', before_message_id_value: oldest.id }],
    ]) check(`Invalid history cursor rejected: ${label}`, (await page(a, value, [400]))?.code === '22023');
    check('Unknown target history is denied', (await page(a, { profile_id_value: crypto.randomUUID() }, [403]))?.code === '42501');

    phase = 'raw-table-boundary';
    for (const [method, body] of [
      ['GET', undefined], ['POST', { sender_id: b.id, profile_id: target, body: 'forged' }],
      ['PATCH', { body: 'forged update' }], ['DELETE', undefined],
    ]) {
      const response = await request(`/rest/v1/beta_synthetic_profile_messages${method === 'POST' ? '' : `?id=eq.${first.id}`}`,
        { method, token: a.token, body, expected: [403] });
      check(`Authenticated direct message-table ${method} denied`, response.data?.code === '42501');
    }
    const unchanged = (await observer.query('select body from public.beta_synthetic_profile_messages where id=$1 and sender_id=$2', [first.id, a.id])).rows[0];
    check('Denied table writes leave original content unchanged', unchanged?.body === 'A06 retry receipt');
    report.status = 'PASS';
  } catch (error) {
    report.status = 'FAIL'; report.failure = { phase, message: error.message }; process.exitCode = 1;
  } finally {
    for (const fixture of fixtures) {
      try {
        const rows = (await observer.query(`select u.id,u.email,u.raw_user_meta_data->>'purpose' as purpose,
          u.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users u
          left join public.profiles p on p.user_id=u.id where u.email=$1`, [fixture.email])).rows;
        assert.ok(rows.length <= 1);
        if (rows.length) {
          validateFixture(rows[0], fixture, runId); fixture.id = rows[0].id; fixture.cleanupValidated = true;
          await request(`/auth/v1/admin/users/${fixture.id}`, { method: 'DELETE', token: service });
        }
        if (!fixture.id) { cleanup.push({ label: fixture.label, status: 'NOT_CREATED' }); continue; }
        const residue = (await observer.query(`select
          (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,
          (select count(*)::int from public.beta_synthetic_profile_messages where sender_id=$1) as messages,
          (select count(*)::int from public.beta_synthetic_profile_interactions where user_id=$1) as interactions,
          (select count(*)::int from public.media_assets where owner_id=$1) as assets`, [fixture.id])).rows[0];
        assert.ok(Object.values(residue).every((value) => value === 0), 'Fixture residue remains');
        cleanup.push({ label: fixture.label, id: fixture.id, status: 'PASS', residue });
      } catch (error) { cleanup.push({ label: fixture.label, status: 'FAIL', message: error.message }); report.status = 'FAIL'; process.exitCode = 1; }
    }
    if (targetRows.length) {
      try {
        const after = (await observer.query('select id,md5(to_jsonb(profile)::text) as fingerprint from public.beta_synthetic_profiles profile where id=any($1::uuid[]) order by id', [targetRows.map((item) => item.id)])).rows;
        check('Existing AI target profiles remain byte-equivalent in database representation', JSON.stringify(after) === JSON.stringify(targetRows));
      } catch (error) { report.status = 'FAIL'; report.targetVerificationError = error.message; process.exitCode = 1; }
    }
    report.finishedAt = new Date().toISOString();
    report.fixtureIds = fixtures.map((fixture) => fixture.id).filter(Boolean);
    report.scriptSha256 = hash(fs.readFileSync(__filename));
    saveReport();
    await setup.end(); await observer.end();
  }
  console.log(JSON.stringify({ status: report.status, runId, phase: report.failure?.phase,
    passed: checks.filter((item) => item.status === 'PASS').length, failed: checks.filter((item) => item.status === 'FAIL'),
    failure: report.failure, history: report.history, cleanup,
    report: path.relative(process.cwd(), path.join(directory, 'results.json')) }, null, 2));
}

module.exports = { validateRun, validateFixture, validateRequest, setOrdinaryRole };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
