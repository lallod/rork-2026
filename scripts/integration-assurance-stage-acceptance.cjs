const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Entry } = require('@napi-rs/keyring');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { connection, OUT, TARGET, CANDIDATE_HASH } = require('./integration-assurance-stage.cjs');
const { writeEvidence } = require('./admin-language-draft-stage-install.cjs');
const api = loadSource('packages/shared/src/integrationAssurance.ts', { globals: { Date } });
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const base = `https://${TARGET.projectRef}.supabase.co`;
const email = 'kurdish.designer@gmail.com';
const unknown = { ownerName: null, expiryState: 'unknown', expiresOn: null };
const trial = { ownerName: 'Staging acceptance test', expiryState: 'unknown', expiresOn: null };
const FILE = 'admin-acceptance.json';

async function protectedState(db, operations) {
  const tables = ['public.profiles', 'public.feature_flags', 'public.release_settings', 'public.release_provider_settings', 'auth.mfa_factors'];
  const state = {};
  for (const table of tables) state[table] = (await db.query(`select count(*)::int count,
    encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from ${table} t`)).rows[0];
  state.accountConfiguration = (await db.query(`select count(*)::int count,
    encode(sha256(convert_to(coalesce(string_agg((to_jsonb(t)-'last_sign_in_at'-'updated_at')::text,E'\n'
    order by (to_jsonb(t)-'last_sign_in_at'-'updated_at')::text collate "C"),''),'UTF8')),'hex') sha256 from auth.users t`)).rows[0];
  state.oldAudits = (await db.query(`select count(*)::int count,
    encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256
    from public.admin_actions t where not (action='integration_assurance_recorded' and metadata->>'operation_id'=any($1::text[]))`, [operations])).rows[0];
  return state;
}

async function main() {
  assert.equal(process.argv.length, 3); assert.equal(process.argv[2], '--existing-admin-staging');
  assert.equal(process.env.SUPABASE_TARGET_CONFIRM, TARGET.projectRef);
  assert.equal(fs.existsSync(path.join(OUT, FILE)), false, 'C01_EXISTING_ACCEPTANCE_REQUIRES_RECONCILIATION');
  assert.equal(fs.existsSync(path.join(OUT, 'admin-acceptance-intent.json')), false, 'C01_DO_NOT_REPEAT_WRITES');
  const installed = JSON.parse(fs.readFileSync(path.join(OUT, 'receipt.json')));
  assert.equal(installed.status, 'INSTALLED_BOUND_VERIFIED'); assert.equal(installed.candidateSha256, CANDIDATE_HASH);
  const anon = new Entry('kurdlove-supabase-anon', TARGET.projectRef).getPassword();
  const password = new Entry(`kurdlove-super-admin-${TARGET.projectRef}`, email).getPassword();
  assert.ok(anon && password, 'C01_EXISTING_SIGNIN_REQUIRED');
  const operations = [crypto.randomUUID(), crypto.randomUUID()];
  const checks = [], db = connection();
  let token, userId, initial, before, failure, restored = false, signedIn = false, localSessionClosed = false;
  const request = async (url, body, authorized = true) => {
    const response = await fetch(base + url, { method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { apikey: anon, 'content-type': 'application/json', ...(authorized && token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const call = (name, body, authorized = true) => request('/rest/v1/rpc/' + name, body, authorized);
  const readSnapshot = async (scope = TARGET) => {
    const result = await call('admin_read_integration_assurance', { target: scope, integration_id: 'supabase', before_revision: null });
    assert.equal(result.status, 200, 'C01_AUTHENTICATED_READ_FAILED');
    return api.readAssuranceSnapshot(result.body, TARGET, 'supabase');
  };
  const record = async command => {
    const result = await call('admin_record_integration_assurance', { target: TARGET, command });
    assert.equal(result.status, 200, 'C01_WRITE_ACKNOWLEDGEMENT_MISSING');
    return api.readAssuranceReceipt(result.body, TARGET, command);
  };
  const restoreCommand = { integrationId: 'supabase', operationId: operations[1], expectedRevision: 1, action: 'set_details', data: unknown };
  try {
    await db.connect(); before = await protectedState(db, operations);
    const admins = (await db.query(`select user_id from public.profiles where role='super_admin' and status='active'
      and deleted_at is null and not coalesce(is_synthetic_user,false)`)).rows;
    assert.equal(admins.length, 1);
    const guests = await call('admin_read_integration_assurance', { target: TARGET, integration_id: 'supabase', before_revision: null }, false);
    assert.ok([401, 403].includes(guests.status)); assert.equal(guests.body?.code, '42501');
    checks.push({ name: 'Unauthenticated HTTP read denied', status: 'PASS' });
    const auth = await request('/auth/v1/token?grant_type=password', { email, password }, false);
    if (auth.status !== 200) {
      failure = { stage: 'existing-admin-signin', httpStatus: auth.status, code: auth.body?.error_code || 'SIGNIN_NOT_ACCEPTED' };
      return;
    }
    token = auth.body.access_token; userId = auth.body.user?.id;
    assert.ok(token); assert.equal(userId, admins[0].user_id); signedIn = true;
    checks.push({ name: 'Actual existing super-admin authenticated over HTTPS', status: 'PASS' });
    for (const id of api.integrationIds) {
      const response = await call('admin_read_integration_assurance', { target: TARGET, integration_id: id, before_revision: null });
      assert.equal(response.status, 200);
      const snapshot = api.readAssuranceSnapshot(response.body, TARGET, id);
      assert.equal(snapshot.revision, 0); assert.deepEqual(JSON.parse(JSON.stringify(snapshot.details)), unknown);
    }
    checks.push({ name: 'Nine bound integration contracts read through PostgREST', status: 'PASS' });
    initial = await readSnapshot();
    const wrongTarget = await call('admin_read_integration_assurance', { target: { ...TARGET, environment: 'production' }, integration_id: 'supabase', before_revision: null });
    assert.equal(wrongTarget.status, 400); assert.equal(wrongTarget.body?.message, 'C01_TARGET_MISMATCH');
    checks.push({ name: 'Same account cannot cross the staging target binding', status: 'PASS' });
    const command = { integrationId: 'supabase', operationId: operations[0], expectedRevision: 0, action: 'set_details', data: trial };
    writeEvidence(OUT, 'admin-acceptance-intent.json', { task: 'C01', target: TARGET, candidateSha256: CANDIDATE_HASH,
      operations, command, restoreCommand, recordedAt: new Date().toISOString(), note: 'Temporary test label only. Restore unknown values; retain the two audit/history rows. No provider test claim.' });
    const receipt = await record(command), observed = await readSnapshot();
    assert.equal(observed.revision, 1); assert.deepEqual(JSON.parse(JSON.stringify(observed.details)), trial);
    assert.equal(observed.history[0].recordedBy, userId);
    checks.push({ name: 'Actual admin write is persisted and attributed', status: 'PASS' });
    assert.deepEqual(await record(command), receipt);
    assert.equal((await readSnapshot()).revision, 1);
    checks.push({ name: 'Exact HTTP retry returns the same receipt without another event', status: 'PASS' });
    const conflict = await call('admin_record_integration_assurance', { target: TARGET, command: { ...command, operationId: crypto.randomUUID() } });
    assert.ok(conflict.status >= 400); assert.equal(conflict.body?.code, '40001'); assert.equal(conflict.body?.message, 'C01_REVISION_CONFLICT');
    const changedReplay = await call('admin_record_integration_assurance', { target: TARGET, command: { ...command, data: unknown } });
    assert.ok(changedReplay.status >= 400); assert.equal(changedReplay.body?.code, '40001'); assert.equal(changedReplay.body?.message, 'C01_REPLAY_CONFLICT');
    checks.push({ name: 'Stale and changed-retry HTTP writes rejected', status: 'PASS' });
    await record(restoreCommand);
    const final = await readSnapshot();
    assert.equal(final.revision, 2); assert.deepEqual(JSON.parse(JSON.stringify(final.details)), unknown);
    assert.equal(final.history.length, 2); assert.equal(final.evidenceVerification, 'operator_reference_only');
    restored = true;
    checks.push({ name: 'Temporary label restored to unknown; history retained', status: 'PASS' });
    const audits = (await db.query(`select admin_id,action,metadata from public.admin_actions
      where action='integration_assurance_recorded' and metadata->>'operation_id'=any($1::text[]) order by created_at`, [operations])).rows;
    assert.equal(audits.length, 2);
    for (const row of audits) {
      assert.equal(row.admin_id, userId); assert.equal(row.metadata.environment, 'staging');
      assert.equal(row.metadata.project_ref, TARGET.projectRef);
      assert.deepEqual(Object.keys(row.metadata).sort(), ['environment', 'integration_id', 'kind', 'operation_id', 'project_ref', 'revision']);
    }
    checks.push({ name: 'Exactly two existing-admin audit rows; no owner value or secret in audit', status: 'PASS' });
  } catch (error) {
    failure = { stage: 'admin-acceptance', code: error.code || 'C01_ACCEPTANCE_FAILED',
      check: error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'Request failed; no automatic replay' };
  } finally {
    if (signedIn && initial && !restored) {
      // Reconcile the known operation before cleanup; never overwrite a later operator edit.
      try {
        const state = await readSnapshot();
        if (state.revision === 1 && state.history[0]?.operationId === operations[0] && JSON.stringify(state.details) === JSON.stringify(trial)) {
          await record(restoreCommand); restored = (await readSnapshot()).revision === 2;
        } else if (state.revision === 0) restored = true;
      } catch { /* Keep the exact intent for operator reconciliation, never manufacture success. */ }
    }
    if (token) {
      const logout = await request('/auth/v1/logout?scope=local', undefined).catch(() => null);
      localSessionClosed = logout?.status === 204;
    }
    let unchanged = false;
    try {
      if (before) { assert.deepEqual(await protectedState(db, operations), before); unchanged = true; }
    } catch { if (!failure) failure = { stage: 'preservation', code: 'C01_PROTECTED_STATE_DIFFERENT' }; }
    await db.end().catch(() => {});
    const report = { task: 'C01', target: TARGET, observedAt: new Date().toISOString(), candidateSha256: CANDIDATE_HASH,
      actualExistingAdmin: signedIn, actorFingerprint: userId ? hash(userId) : null, checks,
      testValuesRestored: restored, protectedConfigurationAndOldAuditsUnchanged: unchanged, localSessionClosed,
      accepted: signedIn && restored && unchanged && localSessionClosed && !failure, failure,
      adminAccountsCreated: 0, providerTestsRecorded: 0, providerActivation: false, productionChanged: false,
      frontendAcceptance: false, note: 'API/storage acceptance only. No service-role writes, forged JWTs, account changes, or deployment. Login timestamps/session records may change from normal sign-in.' };
    writeEvidence(OUT, FILE, report); console.log(JSON.stringify(report)); if (!report.accepted) process.exitCode = 1;
  }
}

if (require.main === module) main().catch(error => { console.error(error.code || 'C01_ACCEPTANCE_REFUSED'); process.exitCode = 1; });
