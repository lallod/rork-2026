const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const { PURPOSE, validateRun, validateFixture, validateRequest } = require('./a06-stage-rsvp-capacity-check.cjs');
const runId = crypto.randomUUID(), id = crypto.randomUUID();
const f = { id, email: `a06-rsvp-host-${runId}@qa.invalid`, token: 'ordinary-token' };
const s = { runId, fixtures: [f], event: crypto.randomUUID(), aiEvent: crypto.randomUUID(), anon: 'anon-token', service: 'service-token' };
const row = { id, email: f.email, purpose: PURPOSE, run_id: runId, role: 'member' };
const route = `/rest/v1/event_rsvps?event_id=eq.${s.event}&user_id=eq.${id}&select=event_id,user_id,status`;
const request = (r, method, body, token = f.token, state = s) => validateRequest(r, { method, token, body }, state);
test('Requires staging, confirmation, TLS and explicit cleanup', () => {
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF, SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };
  validateRun(env, ['--disposable-fixtures', '--confirm-cleanup']);
  for (const patch of [{ SUPABASE_TARGET_PROJECT_REF: 'production' }, { SUPABASE_TARGET_CONFIRM: '' }, { SUPABASE_TARGET_DB_HOST: 'localhost' }, { SUPABASE_TARGET_DB_CA_FILE: '' }]) {
    assert.throws(() => validateRun({ ...env, ...patch }, ['--disposable-fixtures', '--confirm-cleanup']));
  }
  assert.throws(() => validateRun(env, ['--disposable-fixtures']));
});
test('Only exact disposable ordinary account may be touched', () => {
  validateFixture(row, f, runId);
  for (const patch of [{ role: 'admin' }, { role: 'super_admin' }, { purpose: 'other' }, { run_id: crypto.randomUUID() }, { email: 'real@example.com' }, { id: crypto.randomUUID() }]) {
    assert.throws(() => validateFixture({ ...row, ...patch }, f, runId));
  }
});
test('Service credential only creates labeled fixtures or cleans verified fixture', () => {
  const body = { email: f.email, password: 'test-only', email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: runId, display_name: 'RSVP fixture' } };
  request('/auth/v1/admin/users', 'POST', body, s.service);
  for (const patch of [{ email: 'real@example.com' }, { app_metadata: { role: 'admin' } }, { user_metadata: {} }, { email_confirm: false }]) {
    assert.throws(() => request('/auth/v1/admin/users', 'POST', { ...body, ...patch }, s.service));
  }
  assert.throws(() => request(route, 'PATCH', { bio: 'service not allowed' }, s.service));
  assert.throws(() => request(`/auth/v1/admin/users/${id}`, 'DELETE', undefined, s.service));
  request(`/auth/v1/admin/users/${id}`, 'DELETE', undefined, s.service, { ...s, fixtures: [{ ...f, cleanupValidated: true }] });
  assert.throws(() => request(`/auth/v1/admin/users/${crypto.randomUUID()}`, 'DELETE', undefined, s.service, { ...s, fixtures: [{ ...f, cleanupValidated: true }] }));
});
test('Refuses other origins, unknown tokens and nonfixture login', () => {
  for (const r of ['https://example.com' + route, '//example.com' + route, '/auth/v1/admin/users']) assert.throws(() => request(r, 'GET'));
  assert.throws(() => request(route, 'GET', undefined, 'unknown-token'));
  request('/auth/v1/token?grant_type=password', 'POST', { email: f.email, password: 'test' }, s.anon);
  assert.throws(() => request('/auth/v1/token?grant_type=password', 'POST', { email: 'real@example.com', password: 'test' }, s.anon));
});
test('Only exact fixture RSVP rows and supported mutations', () => {
  request(route, 'GET'); request(route, 'DELETE'); request(route, 'PATCH', {status:'going'});
  for (const r of ['/rest/v1/event_rsvps?select=event_id,user_id,status', route+'&user_id=not.is.null', route+'&or=(user_id.not.is.null)',route.replace(id,crypto.randomUUID()),route.replace(s.event,crypto.randomUUID())]) assert.throws(()=>request(r,'DELETE'));
  assert.throws(()=>request(route,'PATCH',{status:'going',user_id:id}));
  const r='/rest/v1/event_rsvps?on_conflict=event_id,user_id&select=event_id,user_id,status';
  request(r,'POST',{event_id:s.event,user_id:id,status:'going'});
  for(const b of [{event_id:crypto.randomUUID(),user_id:id,status:'going'},{event_id:s.event,user_id:crypto.randomUUID(),status:'going'},{event_id:s.event,user_id:id,status:'going',role:'admin'}])assert.throws(()=>request(r,'POST',b));
});
test('Only fixture-targeted capacity and engagement RPCs', () => {
  request('/rest/v1/rpc/get_event_rsvp_summaries','POST',{requested_event_ids:[s.event]});
  request('/rest/v1/rpc/beta_synthetic_activity_engagement','POST',{activity_ids:[s.aiEvent]});
  const r='/rest/v1/rpc/set_beta_synthetic_activity_interaction', b={activity_id_value:s.aiEvent,interaction_type_value:'rsvp',enabled_value:true};
  request(r,'POST',b);
  for(const change of [{activity_id_value:crypto.randomUUID()},{interaction_type_value:'like'},{user_id:id}])assert.throws(()=>request(r,'POST',{...b,...change}));
  assert.throws(()=>request('/rest/v1/rpc/other','POST',{}));
});
