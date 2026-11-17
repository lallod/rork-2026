const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto'), fs = require('node:fs');
const { TARGETS, bodyFor, validateRequest, denied, sqlProbe, validateOperatorGuard } = require('./a06-stage-privileged-media-rpc-check.cjs');
const { validateRun } = require('./a06-stage-reaction-values-check.cjs');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const s = { runId: crypto.randomUUID(), missingId: crypto.randomUUID(), anon: 'anon', service: 'service',
  fixtures: [{ id: crypto.randomUUID(), token: 'member' }], preflightDenied: new Set() };
const source = fs.readFileSync(require.resolve('./a06-stage-privileged-media-rpc-check.cjs'), 'utf8');

test('only exact staging with explicit disposable cleanup is accepted', () => {
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
    SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };
  const args = ['--disposable-fixtures', '--confirm-cleanup'];
  assert.doesNotThrow(() => validateRun(env, args));
  assert.throws(() => validateRun({ ...env, SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, args));
  assert.throws(() => validateRun(env, ['--apply']));
});

test('every HTTP role/function requires its own prior SQL denial', () => {
  assert.equal(TARGETS.length, 15);
  assert.equal(new Set(TARGETS.map(t => t.name)).size, 15);
  for (const target of TARGETS) for (const [role, token] of [['anon', s.anon], ['authenticated', 'member']]) {
    const route = '/rest/v1/rpc/' + target.name, options = { method: 'POST', token, body: bodyFor(target, s) };
    const scope = { ...s, preflightDenied: new Set() };
    assert.throws(() => validateRequest(route, options, scope));
    scope.preflightDenied.add(role + '/' + target.name);
    assert.doesNotThrow(() => validateRequest(route, options, scope));
    assert.throws(() => validateRequest(route, { ...options, token: s.service }, scope));
    assert.throws(() => validateRequest(route, { ...options, token: 'unknown' }, scope));
    assert.throws(() => validateRequest(route, { ...options, body: { ...options.body, role: 'admin' } }, scope));
  }
});

test('no parameter, method, origin or route escape', () => {
  const target = TARGETS.find(t => t.name === 'cleanup_profile_media_dependents');
  const route = '/rest/v1/rpc/' + target.name, options = { method: 'POST', token: 'member', body: bodyFor(target, s) };
  const scope = { ...s, preflightDenied: new Set(['authenticated/' + target.name]) };
  for (const bad of ['https://example.com' + route, '//example.com' + route, route + '?override=1', '/functions/v1/process-media-deletions'])
    assert.throws(() => validateRequest(bad, options, scope));
  assert.throws(() => validateRequest(route, { ...options, method: 'GET' }, scope));
  assert.throws(() => validateRequest(route, { ...options, body: { profile_user_id: crypto.randomUUID() } }, scope));
});

test('session-user-sensitive predicate requires exact read-only body and guard-first caller', () => {
  const functions = [
    { proname: 'can_manage_synthetic_photo_pool', security_definer: true, member_execute: true,
      proconfig: ['search_path=public, auth'], body: "select public.is_admin() or coalesce(auth.role(), '') = 'service_role' or session_user = 'postgres';" },
    { proname: 'sync_synthetic_profile_photos_from_pool', body: "begin if not public.can_manage_synthetic_photo_pool() then raise exception 'Only active admins or trusted server operators can sync synthetic profile photos.'; end if;" },
  ];
  assert.doesNotThrow(() => validateOperatorGuard(functions));
  assert.throws(() => validateOperatorGuard([{ ...functions[0], body: 'select true;' }, functions[1]]));
  assert.throws(() => validateOperatorGuard([functions[0], { ...functions[1], body: 'begin delete from public.profile_photos; ' + functions[1].body }]));
  const route = '/rest/v1/rpc/can_manage_synthetic_photo_pool', options = { method: 'POST', token: 'member', body: {} };
  assert.throws(() => validateRequest(route, options, s));
  assert.doesNotThrow(() => validateRequest(route, options, { ...s, operatorGuardVerified: true }));
  assert.throws(() => validateRequest(route, { ...options, token: s.service }, { ...s, operatorGuardVerified: true }));
  assert.throws(() => validateRequest(route, { ...options, body: { role: 'admin' } }, { ...s, operatorGuardVerified: true }));
});

test('permission errors cannot be confused with malformed calls or write-only errors', () => {
  const admin = TARGETS[0], server = TARGETS.find(t => !t.admin);
  assert.equal(denied(admin, 'authenticated', 'P0001', 'Admin access required.'), true);
  assert.equal(denied(server, 'authenticated', '42501', ''), true);
  for (const code of ['25006', '42883', 'PGRST202', '22P02', 'XX000', undefined]) {
    assert.equal(denied(admin, 'authenticated', code, 'Admin'), false);
    assert.equal(denied(server, 'anon', code, ''), false);
  }
  assert.equal(denied(admin, 'authenticated', 'P0001', 'Unknown target'), false);
});

test('identity-check failures never count as target RPC denial', async () => {
  const db = { async query(sql) {
    if (typeof sql === 'string' && sql.startsWith('select current_user')) throw Object.assign(Error('identity failed'), { code: '42501' });
    return { rows: [] };
  } };
  await assert.rejects(sqlProbe(db, TARGETS[0], s, 'authenticated'), /identity failed/);
});

test('probe transactions stay read-only with no deployment or worker execution', () => {
  assert.match(source, /begin isolation level repeatable read read only/);
  assert.match(source, /await db\.query\('rollback'\)/);
  assert.doesNotMatch(source, /default_transaction_read_only=off|\.query\(['"`]commit|applyAtomic\(|cron\.schedule/);
  assert.match(source, /current\.validateApplied\(before\.active/);
  assert.match(source, /validateFixture\(rows\[0\], f, s\.runId\)/);
  assert.match(source, /result\.afterFingerprint === result\.beforeFingerprint/);
});
