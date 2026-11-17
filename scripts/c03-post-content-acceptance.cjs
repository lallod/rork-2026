const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Entry } = require('@napi-rs/keyring');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot: baseSnapshot } = require('./c03-safety-hosted-acceptance.cjs');
const { validateFixture } = require('./c03-member-access-stage.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c03-post-hide-read-2026-10-20/hosted');
const PROJECT = 'jajzwkfwuoxkvisvznet';
const OWNER = '14b63a4f-099e-43c8-b29f-3dc3929f11f0';
const OTHER = 'c2741ba3-9008-4a59-8e74-8c493faf8521';
const BODY = 'C03 private QA 2026-10-20. Fictional staging content for post-hide and report-target acceptance only. Remove after verification.';
const REASON = 'C03 private QA 2026-10-20 - post target test';
const DETAILS = 'Controlled staging report on the reporter own fictional private QA post. No allegation about any person. Test Hide, then reject this report and soft-delete the QA post. Preserve history.';
const APPROVAL = 'Owner fortsett/neste on 2026-10-20 after the specific request to install only the staging SELECT policy and create/test/clean up one private C05 QA post, report and inactive own post hide. No production, new admin, MFA, purchase or publication.';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const read = name => JSON.parse(fs.readFileSync(path.join(OUT, name), 'utf8'));
const save = (name, value) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const fixture = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp/c05-publication-fixture-private-20261011.json'), 'utf8'));

async function snapshot(ids) {
  const state = await baseSnapshot(), db = connection(); await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: PROJECT, environment: 'staging' }]);
    const member = (await db.query(`select p.user_id,p.role,p.status,p.profile_visibility,p.deleted_at,p.is_synthetic_user,
      u.email,u.raw_user_meta_data,public.is_real_active_profile(p.user_id) eligible from public.profiles p
      join auth.users u on u.id=p.user_id where p.user_id=$1`, [OWNER])).rows[0];
    validateFixture(fixture(), member); assert.equal(member.eligible, true);
    const authStable = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(value::text,E'\n'
      order by value::text collate "C"),''),'UTF8')),'hex') sha256 from (select case when id=$1 then
      to_jsonb(u)-'last_sign_in_at'-'updated_at' else to_jsonb(u) end value from auth.users u) x`, [OWNER])).rows[0];
    const sessions = (await db.query('select count(*)::int count from auth.sessions where user_id=$1', [OWNER])).rows[0].count;
    const post = (await db.query('select * from public.posts where id=$1', [ids.postId])).rows[0] ?? null;
    const report = (await db.query('select * from public.reports where id=$1', [ids.reportId])).rows[0] ?? null;
    const hide = (await db.query('select * from public.post_hides where user_id=$1 and post_id=$2', [OWNER, ids.postId])).rows[0] ?? null;
    const eligible = (await db.query("select public.is_visible_moderation_target('post',$1) value", [ids.postId])).rows[0].value;
    async function fingerprint(table, where, values) {
      return (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n'
        order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from ${table} t where ${where}`, values)).rows[0];
    }
    const otherPosts = await fingerprint('public.posts', 'id<>$1', [ids.postId]);
    const otherReports = await fingerprint('public.reports', 'id<>$1', [ids.reportId]);
    const otherHides = await fingerprint('public.post_hides', 'not(user_id=$1 and post_id=$2)', [OWNER, ids.postId]);
    const allAudit = (await db.query('select * from public.admin_actions order by created_at,id')).rows;
    const allEvents = (await db.query('select * from public.moderation_status_events order by created_at,id')).rows;
    const policies = (await db.query("select schemaname,tablename,policyname,cmd,permissive,roles,qual,with_check from pg_policies where schemaname='public' order by tablename,policyname")).rows;
    const triggerDefinitions = (await db.query("select t.tgname,pg_get_triggerdef(t.oid) definition,pg_get_functiondef(t.tgfoid) function from pg_trigger t where t.tgrelid in ('public.posts'::regclass,'public.reports'::regclass,'public.post_hides'::regclass) and not t.tgisinternal order by t.tgrelid,t.tgname")).rows;
    return JSON.parse(JSON.stringify({ ...state, ids, authStable, sessions, post, report, hide, eligible,
      otherPosts, otherReports, otherHides, allAudit, allEvents, policies, triggerDefinitions }));
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
}

function unchanged(before, after, allowed = [], normalSignIn = false, policyChange = false) {
  assert.deepEqual(Object.keys(after.tables), Object.keys(before.tables));
  for (const [name, value] of Object.entries(before.tables))
    if (!allowed.includes(name) && !(normalSignIn && name === 'auth.users')) assert.deepEqual(after.tables[name], value, name);
  for (const key of ['admins', 'block', 'members', 'audit', 'otherBlocks', 'triggers', 'authStable', 'otherPosts', 'otherReports', 'otherHides', 'triggerDefinitions'])
    assert.deepEqual(after[key], before[key], key);
  if (!policyChange) assert.deepEqual(after.policies, before.policies);
  assert.equal(after.sessions, 0);
  for (const key of ['allAudit', 'allEvents', 'receipts'])
    for (const old of before[key]) {
      const field = key === 'receipts' ? 'request_id' : 'id';
      assert.deepEqual(after[key].find(row => row[field] === old[field]), old, key);
    }
}

async function install() {
  assert.equal(fs.existsSync(path.join(OUT, 'install-attempt.json')), false, 'Reconcile uncertain installation before retry');
  const prior = read('before.json'), before = await snapshot(prior.ids); unchanged(prior, before);
  const source = fs.readFileSync(path.join(ROOT, 'supabase/candidates/c03-post-hide-admin-read/policy.sql'), 'utf8');
  const rehearsal = JSON.parse(fs.readFileSync(path.join(OUT, '../candidate.json'), 'utf8'));
  assert.equal(sha(source), rehearsal.candidateSha256); assert.equal(rehearsal.status, 'PASS_CANDIDATE_ROLLED_BACK');
  assert.equal(before.policies.some(p => p.policyname === 'post_hides_admin_read'), false);
  save('install-attempt.json', { at: new Date().toISOString(), approval: APPROVAL, sourceSha256: sha(source), before });
  const db = connection(); await db.connect();
  try {
    await db.query('begin'); await db.query("set local lock_timeout='3s'"); await db.query("set local statement_timeout='10s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: PROJECT, environment: 'staging' }]);
    await db.query(source); await db.query('commit');
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
  const after = await snapshot(prior.ids); unchanged(before, after, [], false, true);
  const added = after.policies.filter(p => !before.policies.some(old => old.tablename === p.tablename && old.policyname === p.policyname));
  assert.equal(added.length, 1); assert.equal(added[0].tablename, 'post_hides'); assert.equal(added[0].policyname, 'post_hides_admin_read');
  assert.equal(added[0].cmd, 'SELECT'); assert.equal(added[0].roles, '{authenticated}'); assert.equal(added[0].with_check, null);
  assert.deepEqual(after.policies.filter(p => p !== added[0]), before.policies);
  save('installed.json', { status: 'PASS_SELECT_POLICY_INSTALLED_STAGING_ONLY', approval: APPROVAL, sourceSha256: sha(source), addedPolicy: added[0], ...after });
}

async function withMember(work, traceName) {
  const credentials = fixture(), anon = new Entry('kurdlove-supabase-anon', PROJECT).getPassword();
  assert.ok(anon); let token;
  const responses = [];
  async function request(route, body, method = 'POST', anonymous = false) {
    assert.match(route, /^\/(auth\/v1\/(token\?grant_type=password|user|logout\?scope=local)|rest\/v1\/(posts|reports|post_hides)\?)/);
    const response = await fetch(`https://${PROJECT}.supabase.co${route}`, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { apikey: anon, ...(token && !anonymous ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', Prefer: 'return=representation' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    responses.push({ route, method, status: response.status, anonymous });
    return { status: response.status, body: await response.json().catch(() => null) };
  }
  try {
    let password = new Entry(credentials.keyringService, credentials.keyringAccount).getPassword(); assert.ok(password);
    const auth = await request('/auth/v1/token?grant_type=password', { email: credentials.email, password }); password = undefined;
    token = auth.body?.access_token;
    assert.equal(auth.status, 200); assert.equal(auth.body?.user?.id, OWNER); assert.ok(token);
    const verified = await request('/auth/v1/user', undefined, 'GET'); assert.equal(verified.status, 200); assert.equal(verified.body?.id, OWNER);
    await work(request);
  } finally {
    if (token) { const logout = await request('/auth/v1/logout?scope=local'); token = undefined; assert.equal(logout.status, 204); }
    if (traceName) save(traceName, { at: new Date().toISOString(), responses });
  }
  return responses;
}

async function create(resume = false) {
  const attempt = resume ? 'resume-create-attempt.json' : 'create-attempt.json';
  assert.equal(fs.existsSync(path.join(OUT, attempt)), false, 'Reconcile uncertain creation before retry');
  const prior = read('installed.json'), before = await snapshot(prior.ids);
  unchanged(prior, before, resume ? ['public.posts'] : [], resume);
  if (resume) {
    const diagnosis = read('creation-read-reconciliation.json');
    assert.equal(diagnosis.checks[0].status, 401); assert.equal(diagnosis.checks[0].body.code, '42501');
    assert.equal(before.post.body, BODY); assert.equal(before.post.author_id, OWNER);
    assert.equal(before.post.visibility, 'private'); assert.equal(before.post.status, 'approved'); assert.equal(before.post.deleted_at, null);
    assert.equal(before.tables['public.posts'].count, prior.tables['public.posts'].count + 1);
  } else assert.equal(before.post, null);
  assert.equal(before.report, null); assert.equal(before.hide, null);
  const { postId, reportId } = before.ids;
  save(attempt, { at: new Date().toISOString(), approval: APPROVAL, before, resumeExistingPost: resume });
  const responses = await withMember(async request => {
    if (!resume) {
      const post = await request('/rest/v1/posts?select=id,author_id,visibility,status', { id: postId, author_id: OWNER, body: BODY, visibility: 'private' });
      assert.equal(post.status, 201, 'Private QA post creation failed');
      assert.deepEqual(post.body, [{ id: postId, author_id: OWNER, visibility: 'private', status: 'approved' }]);
    }
    const anon = await request(`/rest/v1/posts?select=id&id=eq.${postId}`, undefined, 'GET', true);
    if (anon.status === 200) assert.deepEqual(anon.body, []);
    else { assert.ok([401, 403].includes(anon.status)); assert.equal(anon.body?.code, '42501'); }
    const owner = await request(`/rest/v1/posts?select=id&id=eq.${postId}`, undefined, 'GET');
    assert.equal(owner.status, 200); assert.deepEqual(owner.body, [{ id: postId }]);
    const report = await request('/rest/v1/reports?select=id,status', { id: reportId, reporter_id: OWNER,
      target_type: 'post', target_id: postId, category: 'other', reason: REASON, details: DETAILS, severity: 'low', evidence_media_asset_ids: [] });
    assert.equal(report.status, 201); assert.deepEqual(report.body, [{ id: reportId, status: 'pending' }]);
    const hide = await request('/rest/v1/post_hides?select=user_id,post_id,deleted_at', { user_id: OWNER, post_id: postId, deleted_at: new Date().toISOString() });
    assert.equal(hide.status, 201); assert.equal(hide.body.length, 1); assert.ok(hide.body[0].deleted_at);
  }, resume ? 'resume-create-http.json' : 'create-http.json');
  const after = await snapshot(before.ids); unchanged(prior, after, ['public.posts', 'public.reports', 'public.post_hides'], true);
  for (const name of ['public.posts', 'public.reports', 'public.post_hides']) assert.equal(after.tables[name].count, prior.tables[name].count + 1);
  assert.equal(after.eligible, true); assert.equal(after.post.visibility, 'private'); assert.equal(after.post.body, BODY);
  assert.equal(after.report.status, 'pending'); assert.ok(after.hide.deleted_at);
  assert.deepEqual(after.allAudit, before.allAudit); assert.deepEqual(after.allEvents, before.allEvents); assert.deepEqual(after.receipts, before.receipts);
  const db = connection(); await db.connect();
  try {
    await db.query('begin');
    await db.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true)", [JSON.stringify({ sub: OTHER, role: 'authenticated' }), OTHER]);
    await db.query('set local role authenticated');
    assert.equal((await db.query('select count(*)::int count from public.posts where id=$1', [postId])).rows[0].count, 0);
    await db.query('reset role'); await db.query('rollback');
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
  save('created.json', { status: 'PASS_PRIVATE_MEMBER_FIXTURES_CREATED', responses,
    creationReconciliation: resume ? 'Initial attempt created the private post, then stopped on an unexpectedly strict anonymous HTTP 401/is_admin execution denial. Read-only diagnosis confirmed owner read, no report/hide and no remaining session. Continued once with the same post; no security change or duplicate post.' : null,
    otherMemberRead: '0 rows under actual RLS with SQL role context, not normal Auth', ...after });
}

function verifyAction(mode, before, after) {
  const safety = mode === 'after-restore' || mode === 'after-deactivate';
  const targetHide = mode === 'after-target-hide';
  const allowed = safety ? ['public.post_hides', 'public.admin_actions', 'c03_moderation.receipts']
    : ['public.reports', 'public.admin_actions', 'public.moderation_status_events', 'c03_moderation.receipts', ...(targetHide ? ['public.posts'] : [])];
  unchanged(before, after, allowed);
  assert.equal(after.allAudit.length, before.allAudit.length + 1); assert.equal(after.receipts.length, before.receipts.length + 1);
  for (const name of ['public.admin_actions', 'c03_moderation.receipts']) assert.equal(after.tables[name].count, before.tables[name].count + 1);
  const audit = after.allAudit.find(x => !before.allAudit.some(y => y.id === x.id));
  const receipt = after.receipts.find(x => !before.receipts.some(y => y.request_id === x.request_id));
  assert.equal(audit.admin_id, after.admins[0].user_id); assert.equal(receipt.actor_id, after.admins[0].user_id);
  assert.equal(receipt.receipt.format, 'kurdlove.moderation-receipt.v1'); assert.equal(receipt.receipt.requestId, receipt.request_id);
  if (safety) {
    assert.equal(after.tables['public.post_hides'].count, before.tables['public.post_hides'].count);
    const restoring = mode === 'after-restore';
    assert.equal(before.hide.deleted_at === null, !restoring); assert.equal(after.hide.deleted_at === null, restoring);
    for (const key of Object.keys(before.hide)) if (key !== 'deleted_at') assert.deepEqual(after.hide[key], before.hide[key]);
    assert.equal(audit.action, 'admin_update_safety_data'); assert.equal(audit.target_type, 'post_hide'); assert.equal(audit.target_id, before.ids.postId);
    assert.equal(audit.metadata.user_id, OWNER); assert.equal(audit.metadata.post_id, before.ids.postId);
    assert.equal(audit.metadata.safety_action, restoring ? 'restore_post_hide' : 'deactivate_post_hide');
    assert.equal(receipt.receipt.operation, 'safety'); assert.deepEqual(receipt.receipt.result, { updated: true });
  } else {
    const next = targetHide ? 'hidden' : 'rejected', delta = targetHide ? 2 : 1;
    assert.equal(after.report.status, next); assert.equal(after.report.resolved_by, after.admins[0].user_id); assert.ok(after.report.resolved_at);
    for (const key of Object.keys(before.report)) if (!['status', 'resolved_at', 'resolved_by', 'resolution_note'].includes(key)) assert.deepEqual(after.report[key], before.report[key], key);
    assert.equal(after.tables['public.reports'].count, before.tables['public.reports'].count);
    assert.equal(after.tables['public.moderation_status_events'].count, before.tables['public.moderation_status_events'].count + delta);
    assert.equal(after.allEvents.length, before.allEvents.length + delta);
    const events = after.allEvents.filter(x => !before.allEvents.some(y => y.id === x.id));
    const reportEvent = events.find(x => x.target_type === 'report');
    assert.equal(reportEvent.target_id, before.ids.reportId); assert.equal(reportEvent.previous_status, before.report.status); assert.equal(reportEvent.next_status, next);
    const moderatedTarget = targetHide ? { targetType: 'post', targetId: before.ids.postId, status: 'hidden' } : null;
    assert.equal(audit.action, 'moderate_report'); assert.equal(audit.target_type, 'report'); assert.equal(audit.target_id, before.ids.reportId);
    assert.equal(audit.metadata.status, next); assert.deepEqual(audit.metadata.moderatedTarget, moderatedTarget);
    assert.equal(receipt.receipt.operation, 'report'); assert.deepEqual(receipt.receipt.result, { moderated: true, moderatedTarget });
    if (targetHide) {
      assert.equal(before.post.status, 'approved'); assert.equal(after.post.status, 'hidden');
      for (const key of Object.keys(before.post)) if (key !== 'status') assert.deepEqual(after.post[key], before.post[key], key);
      const event = events.find(x => x.target_type === 'post');
      assert.equal(event.target_id, before.ids.postId); assert.equal(event.previous_status, 'approved'); assert.equal(event.next_status, 'hidden');
    }
  }
}

async function cleanup() {
  assert.equal(fs.existsSync(path.join(OUT, 'cleanup-attempt.json')), false, 'Reconcile uncertain cleanup before retry');
  const prior = read('after-reject.json'), before = await snapshot(prior.ids); unchanged(prior, before);
  assert.equal(before.post.body, BODY); assert.equal(before.post.author_id, OWNER); assert.equal(before.post.visibility, 'private');
  assert.equal(before.post.status, 'hidden'); assert.equal(before.report.status, 'rejected'); assert.ok(before.hide.deleted_at);
  save('cleanup-attempt.json', { at: new Date().toISOString(), before });
  const responses = await withMember(async request => {
    const result = await request(`/rest/v1/posts?id=eq.${before.ids.postId}&author_id=eq.${OWNER}&select=id,deleted_at`, { deleted_at: new Date().toISOString() }, 'PATCH');
    assert.equal(result.status, 200); assert.equal(result.body.length, 1); assert.ok(result.body[0].deleted_at);
  }, 'cleanup-http.json');
  const after = await snapshot(before.ids); unchanged(before, after, ['public.posts'], true);
  for (const key of Object.keys(before.post)) if (key !== 'deleted_at') assert.deepEqual(after.post[key], before.post[key], key);
  assert.ok(after.post.deleted_at); assert.equal(after.eligible, false);
  assert.deepEqual(after.report, before.report); assert.deepEqual(after.hide, before.hide);
  save('cleaned.json', { status: 'PASS_QA_POST_SOFT_DELETED_REPORT_REJECTED_HIDE_INACTIVE', responses, ...after });
}

async function main() {
  assert.equal(process.argv.length, 3); const mode = process.argv[2];
  assert.ok(['before', 'install', 'create', 'resume-create', 'after-cancel', 'after-restore', 'after-deactivate', 'after-report-cancel', 'after-target-hide', 'after-reject', 'cleanup'].includes(mode));
  fs.mkdirSync(OUT, { recursive: true });
  if (mode === 'install') await install();
  else if (mode === 'create') await create();
  else if (mode === 'resume-create') await create(true);
  else if (mode === 'cleanup') await cleanup();
  else {
    assert.equal(fs.existsSync(path.join(OUT, `${mode}.json`)), false, 'Preserve previous evidence');
    if (mode === 'before') {
      const ids = { postId: crypto.randomUUID(), reportId: crypto.randomUUID() }, current = await snapshot(ids);
      const previous = JSON.parse(fs.readFileSync(path.join(OUT, '../candidate.json'), 'utf8')).after;
      assert.deepEqual(current.tables, previous.tables, 'Reconcile baseline drift before continuing');
      assert.equal(current.post, null); assert.equal(current.report, null); assert.equal(current.hide, null); assert.equal(current.sessions, 0);
      save('before.json', { status: 'PASS_BASELINE', approval: APPROVAL, ...current });
    } else {
      const prior = read({ 'after-cancel': 'created.json', 'after-restore': 'after-cancel.json', 'after-deactivate': 'after-restore.json',
        'after-report-cancel': 'after-deactivate.json', 'after-target-hide': 'after-report-cancel.json', 'after-reject': 'after-target-hide.json' }[mode]);
      const current = await snapshot(prior.ids);
      if (mode.endsWith('cancel')) { unchanged(prior, current); assert.deepEqual(current.tables, prior.tables); }
      else verifyAction(mode, prior, current);
      save(`${mode}.json`, { status: 'PASS', ...current });
    }
  }
  console.log(JSON.stringify({ mode, status: 'PASS', evidenceDirectory: path.relative(ROOT, OUT) }));
}
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C03_PRIVATE_CONTENT_STOPPED_${error.code || 'UNKNOWN'}`); process.exitCode = 1;
});
module.exports = { verifyAction, unchanged };
