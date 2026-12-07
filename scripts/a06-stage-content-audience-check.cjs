const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { FILE, VERSION, SOURCE_SHA, readState, validateApplied } = require('./a06-activate-stage-content-audience.cjs');
const { appReporter } = require('./a06-stage-report-targets-check.cjs');
const PURPOSE = 'a06_content_audience_http', ORIGIN = `https://${STAGING_REF}.supabase.co`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TARGETS = { post: 'posts', event: 'events', story: 'stories', profile_photo: 'profile_photos', profile_verification: 'profile_verifications', service_listing: 'service_listings' };
function validateRun(env, args) {
  packageConnectionOptions(env); assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--disposable-fixtures', '--confirm-cleanup']);
}
function validateFixture(row, f, runId) {
  assert.ok(row && UUID.test(row.id) && UUID.test(runId)); assert.ok(!f.id || row.id === f.id);
  assert.equal(row.email, f.email); assert.equal(row.purpose, PURPOSE); assert.equal(row.run_id, runId);
  assert.ok(!row.role || row.role === 'member', 'Never touch an administrator');
}
function validateRequest(route, { method, token, body }, s) {
  const u = new URL(route, ORIGIN); assert.equal(u.origin, ORIGIN); assert.ok(route.startsWith('/') && !route.startsWith('//'));
  if (token === s.service) {
    if (route === '/auth/v1/admin/users' && method === 'POST') {
      assert.ok(s.fixtures.some(f => f.email === body.email));
      assert.match(body.email, new RegExp(`^a06-audience-(owner|reporter|outsider)-${s.runId}@qa\\.invalid$`));
      assert.equal(body.email_confirm, true); assert.equal(body.app_metadata, undefined);
      assert.ok(Object.keys(body).every(k => ['email', 'password', 'email_confirm', 'user_metadata'].includes(k)));
      assert.deepEqual(body.user_metadata, { purpose: PURPOSE, run_id: s.runId, display_name: 'A06 audience fixture' }); return;
    }
    const id = route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    assert.ok(method === 'DELETE' && UUID.test(id || '') && s.fixtures.some(f => f.id === id && f.cleanupValidated)); return;
  }
  if (route === '/auth/v1/token?grant_type=password') {
    assert.equal(method, 'POST'); assert.equal(token, s.anon); assert.ok(s.fixtures.some(f => f.email === body.email)); return;
  }
  assert.ok(token === s.anon || s.fixtures.some(f => f.token === token));
  if (route === '/auth/v1/user') { assert.equal(method, 'GET'); return; }
  const table = u.pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1];
  assert.ok(table === 'reports' || Object.values(TARGETS).includes(table));
  if (method === 'POST') {
    assert.equal(table, 'reports'); assert.ok(s.fixtures.some(f => f.id === body.reporter_id));
    assert.ok(Object.hasOwn(TARGETS, body.target_type));
    assert.ok(s.rows.get(TARGETS[body.target_type])?.has(body.target_id));
    assert.ok(!body.id || s.reports.has(body.id)); assert.ok(body.target_user_id == null);
    assert.ok(!body.evidence_media_asset_ids?.length);
    assert.ok(Object.keys(body).every(k => ['id', 'reporter_id', 'target_type', 'target_id', 'target_user_id', 'reason', 'category', 'severity', 'details', 'evidence_media_asset_ids'].includes(k))); return;
  }
  assert.equal(method, 'GET');
  assert.ok([...u.searchParams.keys()].every(k => ['id', 'select'].includes(k)));
  assert.equal(u.searchParams.getAll('id').length, 1);
  const filter = u.searchParams.get('id'), allowed = table === 'reports' ? s.reports : s.rows.get(table);
  assert.ok(filter?.startsWith('eq.') && allowed?.has(filter.slice(3)), 'Exact registered fixture required');
  assert.ok(['id', 'id,body', 'id,title', 'id,target_snapshot', 'id,reporter_id,target_type,target_id,target_snapshot'].includes(u.searchParams.get('select')));
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const { createClient } = createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret = key => { const v = new Entry(key, STAGING_REF).getPassword(); assert.ok(v); return v; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const s = { runId: crypto.randomUUID(), fixtures: [], rows: new Map(), reports: new Set(), anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const ids = {};
  for (const [type, table] of Object.entries(TARGETS)) { ids[type] = crypto.randomUUID(); s.rows.set(table, new Set([ids[type]])); }
  ids.provider = crypto.randomUUID();
  const directory = path.join('tmp/a06-content-audience-http', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', runId: s.runId, projectRef: STAGING_REF, startedAt: new Date().toISOString(), sourceSha256: hash(fs.readFileSync(__filename)),
    migration: { version: VERSION, sha256: SOURCE_SHA }, checks: [], cleanup: [], limits: [
      'Actual Auth JWT and HTTP row reads; app createLiveReport with fixture account wrapper, not native UI.',
      'Only disposable ordinary users and their content. No existing admin/MFA, production, flags or schedules touched.',
      'Direct target rows and report receipts only; no child-row, Storage byte, signed-URL or security-definer RPC acceptance.'] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
  const check = (name, pass) => { result.checks.push({ name, status: pass ? 'PASS' : 'FAIL' }); save(); assert.ok(pass, name); };
  const record = (route, data) => { if (route.startsWith('/rest/v1/reports')) for (const r of Array.isArray(data) ? data : [data]) if (UUID.test(r?.id || '')) s.reports.add(r.id); };
  const request = async (route, { method = 'GET', token = s.anon, body } = {}) => {
    validateRequest(route, { method, token, body }, s);
    const response = await fetch(ORIGIN + route, { method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
      headers: { apikey: token === s.service ? s.service : s.anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: body ? JSON.stringify(body) : undefined });
    let data; try { data = await response.json(); } catch { data = null; }
    if (response.ok) record(route, data); return { status: response.status, data };
  };
  const must = r => { assert.ok([200, 201, 204].includes(r.status), `HTTP ${r.status}: ${r.data?.code ?? r.data?.error ?? 'unknown'}`); return r.data; };
  const guardedFetch = async (input, init = {}) => {
    const u = new URL(typeof input === 'string' ? input : input.url), headers = new Headers(init.headers); assert.equal(u.origin, ORIGIN);
    validateRequest(u.pathname + u.search, { method: init.method ?? 'GET', token: headers.get('Authorization')?.replace(/^Bearer /, ''), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined }, s);
    const response = await fetch(input, { ...init, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000) });
    if (response.ok && u.pathname === '/rest/v1/reports') record(u.pathname, await response.clone().json()); return response;
  };
  const identity = email => observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1", [email]);
  const read = (table, id, who, select = 'id') => request(`/rest/v1/${table}?id=eq.${id}&select=${select}`, { token: who?.token });
  const denied = r => [401, 403].includes(r.status) || r.status === 200 && Array.isArray(r.data) && r.data.length === 0;
  let before, phase = 'preflight'; save();
  try {
    await db.connect(); await observer.connect(); before = await readState(observer); validateApplied(before, fs.readFileSync(FILE, 'utf8'));
    result.beforeFingerprint = hash(JSON.stringify(before)); fs.writeFileSync(path.join(directory, 'before.json'), JSON.stringify(before, null, 2) + '\n');
    // Refuse fixtures if currently captured triggers dispatch external work.
    const scan = node => { if (!node || typeof node !== 'object') return; for (const [key, value] of Object.entries(node)) {
      if (key === 'function_definition' && typeof value === 'string') assert.ok(!/(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(value)); else if (value && typeof value === 'object') scan(value);
    } }; scan(before);
    phase = 'fixtures';
    for (const label of ['owner', 'reporter', 'outsider']) {
      const f = { label, email: `a06-audience-${label}-${s.runId}@qa.invalid` }; s.fixtures.push(f);
      const password = crypto.randomBytes(32).toString('base64url') + '!a9';
      f.id = must(await request('/auth/v1/admin/users', { method: 'POST', token: s.service, body: { email: f.email, password, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: s.runId, display_name: 'A06 audience fixture' } } })).id;
      validateFixture((await identity(f.email)).rows[0], f, s.runId); result.fixtures = s.fixtures.map(({ id, label }) => ({ id, label })); save();
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'", [f.id]);
      const session = must(await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: f.email, password } })); assert.equal(session.user.id, f.id); f.token = session.access_token;
      const claims = JSON.parse(Buffer.from(f.token.split('.')[1], 'base64url'));
      check(label + ': ordinary authenticated JWT', claims.role === 'authenticated' && claims.sub === f.id);
      const client = createClient(ORIGIN, s.anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${f.token}` }, fetch: guardedFetch } });
      f.report = appReporter(client, f);
    }
    const [owner, reporter, outsider] = s.fixtures; result.contentFixtures = ids; save();
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable policy fixture',about='A06 isolated policy fixture for HTTP access checks.',
      profile_visibility='everyone',interests=(select array_agg(label) from (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`, [owner.id]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_audience_http')", [owner.id]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_audience_http','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [owner.id]);
    await db.query("insert into public.profile_photos(id,user_id,storage_path,is_primary,status) values($1,$2,$3,true,'approved')", [ids.profile_photo, owner.id, `${owner.id}/a06-audience.png`]);
    check('Owner is public launch-ready fixture', (await db.query('select public.is_public_dating_profile($1) as ok', [owner.id])).rows[0].ok);
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 content fixture','approved','public')", [ids.post, owner.id]);
    await db.query("insert into public.events(id,organizer_id,title,starts_at,status,visibility) values($1,$2,'A06 event fixture',now()+interval '1 day','approved','public')", [ids.event, owner.id]);
    await db.query("insert into public.stories(id,author_id,caption,status) values($1,$2,'A06 expiry fixture','approved')", [ids.story, owner.id]);
    await db.query("insert into public.profile_verifications(id,user_id,status) values($1,$2,'pending')", [ids.profile_verification, owner.id]);
    await db.query("insert into public.service_providers(id,owner_id,display_name,business_name,status) values($1,$2,'A06 fixture','A06 fixture','approved')", [ids.provider, owner.id]);
    await db.query("insert into public.service_listings(id,provider_id,status) values($1,$2,'pending_review')", [ids.service_listing, ids.provider]);
    const caseCheck = async (name, type, expected, reportAllowed = true) => {
      const table = TARGETS[type], id = ids[type], select = type === 'post' ? 'id,body' : type === 'event' ? 'id,title' : 'id';
      check(name + ': reporter read boundary', must(await read(table, id, reporter, select)).length === expected);
      check(name + ': outsider read boundary', must(await read(table, id, outsider, select)).length === expected);
      check(name + ': owner retains read', must(await read(table, id, owner, select)).length === 1);
      if (expected === 0) check(name + ': anonymous gets no target row', denied(await read(table, id, undefined, select)));
      let reportId;
      if (['post', 'event', 'story'].includes(type)) reportId = await reporter.report({ entityType: type, entityId: id, reason: 'A06 fixture', category: 'other' }, reporter.id);
      else {
        const proposed = crypto.randomUUID(); s.reports.add(proposed);
        const response = await request('/rest/v1/reports', { method: 'POST', token: reporter.token, body: { id: proposed, reporter_id: reporter.id, target_type: type, target_id: id, reason: 'A06 fixture', category: 'other', severity: 'medium' } });
        if (!reportAllowed) { check(name + ': report denied', [400, 403].includes(response.status) && /Pending report target is not visible/.test(response.data?.message)); return; }
        reportId = must(response)[0].id;
      }
      const receipt = must(await read('reports', reportId, reporter, 'id,reporter_id,target_type,target_id,target_snapshot'))[0];
      check(name + ': exact private receipt without target content', !!receipt && receipt.reporter_id === reporter.id && receipt.target_id === id && receipt.target_type === type && JSON.stringify(receipt.target_snapshot) === '{}');
      check(name + ': outsider cannot read receipt', must(await read('reports', reportId, outsider)).length === 0);
      check(name + ': reporting does not expand access', must(await read(table, id, reporter, select)).length === expected);
    };
    phase = 'http-contracts';
    for (const type of ['post', 'event', 'story']) await caseCheck(type + ': public', type, 1);
    for (const type of ['post', 'event']) {
      const table = TARGETS[type];
      for (const value of ['private', 'followers']) {
        try { await db.query(`update public.${table} set visibility=$1 where id=$2`, [value, ids[type]]); await caseCheck(type + ': ' + value, type, 0); }
        finally { await db.query(`update public.${table} set visibility='public' where id=$1`, [ids[type]]); }
      }
    }
    try { await db.query("update public.stories set expires_at=now()-interval '1 minute' where id=$1", [ids.story]); await caseCheck('story: expired', 'story', 0); }
    finally { await db.query("update public.stories set expires_at=now()+interval '1 day' where id=$1", [ids.story]); }
    for (const [blocker, blocked, label] of [[reporter.id, owner.id, 'reporter blocks owner'], [owner.id, reporter.id, 'owner blocks reporter']]) {
      try {
        await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [blocker, blocked]);
        // The unrelated third user is not blocked and still has public access.
        for (const type of ['post', 'event', 'story']) {
          check(type + ': ' + label + ' denied', must(await read(TARGETS[type], ids[type], reporter)).length === 0);
          check(type + ': unrelated outsider unaffected', must(await read(TARGETS[type], ids[type], outsider)).length === 1);
          check(type + ': blocked owner retains access', must(await read(TARGETS[type], ids[type], owner)).length === 1);
          const receiptId = await reporter.report({ entityType: type, entityId: ids[type], reason: 'A06 fixture', category: 'other' }, reporter.id);
          check(type + ': known target remains reportable after blocking', must(await read('reports', receiptId, reporter, 'id,target_snapshot')).length === 1);
          check(type + ': block not bypassed by reporting', must(await read(TARGETS[type], ids[type], reporter)).length === 0);
        }
      } finally { await db.query('delete from public.blocks where blocker_id=$1 and blocked_id=$2', [blocker, blocked]); }
    }
    await caseCheck('photo: approved', 'profile_photo', 1);
    try { await db.query("update public.profile_photos set status='pending' where id=$1", [ids.profile_photo]); await caseCheck('photo: pending', 'profile_photo', 0); }
    finally { await db.query("update public.profile_photos set status='approved' where id=$1", [ids.profile_photo]); }
    await caseCheck('verification: pending private', 'profile_verification', 0);
    await caseCheck('listing: pending review', 'service_listing', 0);
    await db.query("update public.service_listings set status='draft' where id=$1", [ids.service_listing]);
    await caseCheck('listing: draft', 'service_listing', 0, false);
    const forgedId = crypto.randomUUID(); s.reports.add(forgedId);
    const forged = await request('/rest/v1/reports', { method: 'POST', token: outsider.token, body: { id: forgedId, reporter_id: reporter.id, target_type: 'post', target_id: ids.post, reason: 'A06 fixture' } });
    check('Report impersonation denied', forged.status === 403 && forged.data?.code === '42501');
  } catch (error) { result.failure = { phase, message: error.message }; }
  finally {
    try {
      for (const f of s.fixtures) {
        const rows = (await identity(f.email)).rows; assert.ok(rows.length <= 1);
        if (rows.length) { validateFixture(rows[0], f, s.runId); f.id = rows[0].id; f.cleanupValidated = true; }
      }
      const users = s.fixtures.filter(f => f.cleanupValidated).map(f => f.id);
      if (users.length) await db.query('delete from public.reports where reporter_id=any($1::uuid[])', [users]);
      for (const f of s.fixtures) {
        if (!f.cleanupValidated) { result.cleanup.push({ label: f.label, status: 'NOT_CREATED' }); continue; }
        await db.query("delete from public.user_legal_consents where user_id=$1 and client_platform='a06_audience_http' and evidence='{\"fixture\":true}'::jsonb", [f.id]);
        must(await request(`/auth/v1/admin/users/${f.id}`, { method: 'DELETE', token: s.service }));
        const residue = (await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,(select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from public.reports where reporter_id=$1) as reports,(select count(*)::int from public.posts where author_id=$1) as posts,
          (select count(*)::int from public.events where organizer_id=$1) as events,(select count(*)::int from public.stories where author_id=$1) as stories,
          (select count(*)::int from public.profile_photos where user_id=$1) as photos,(select count(*)::int from public.profile_verifications where user_id=$1) as verifications,
          (select count(*)::int from public.service_providers where owner_id=$1) as providers,
          (select count(*)::int from public.service_listings where id=$2) as listing,
          (select count(*)::int from public.blocks where blocker_id=$1 or blocked_id=$1) as blocks,
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents`, [f.id, ids.service_listing])).rows[0];
        assert.ok(Object.values(residue).every(n => n === 0), 'Fixture residues remain'); result.cleanup.push({ label: f.label, status: 'PASS', residue }); save();
      }
    } catch (error) { result.cleanup.push({ status: 'FAIL', message: error.message }); }
    if (before) try {
      const after = await readState(observer); validateApplied(after, fs.readFileSync(FILE, 'utf8'));
      result.afterFingerprint = hash(JSON.stringify(after));
      check('Independent readback: existing data, schema, grants, flags, MFA and ledger unchanged', result.afterFingerprint === result.beforeFingerprint);
      fs.writeFileSync(path.join(directory, 'after.json'), JSON.stringify(after, null, 2) + '\n');
    } catch (error) { result.afterFailure = error.message; }
    await db.end(); await observer.end(); result.finishedAt = new Date().toISOString();
    result.status = result.failure || result.afterFailure || result.cleanup.some(c => c.status === 'FAIL') || result.checks.some(c => c.status === 'FAIL') ? 'FAIL' : 'PASS'; save();
    console.log(JSON.stringify({ status: result.status, runId: s.runId, checks: result.checks.length, failure: result.failure, afterFailure: result.afterFailure, cleanup: result.cleanup, evidence: directory }, null, 2));
    if (result.status !== 'PASS') process.exitCode = 1;
  }
}
module.exports = { PURPOSE, ORIGIN, TARGETS, validateRun, validateFixture, validateRequest };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
