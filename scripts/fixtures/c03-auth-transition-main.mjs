import config from './fixture.json' with { type: 'json' };
const base = 'http://127.0.0.1:9000';
const checks = [], workers = new Map(), traces = [];
const check = (value, name) => { if (!value) throw new Error(name); checks.push({ name, status: 'PASS' }); };
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sha = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(n => n.toString(16).padStart(2, '0')).join('');
const enc = value => btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
async function token(role) {
  const data = enc({ alg: 'HS256', typ: 'JWT' }) + '.' + enc({ role, iss: 'isolated-c03', exp: Math.floor(Date.now() / 1000) + 600 });
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(config.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
  return data + '.' + btoa(String.fromCharCode(...signed)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
const service = await token('service_role'), anon = await token('anon');
async function call(route, body, credential = service, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(base + route, { method, headers: { Authorization: 'Bearer ' + credential,
    apikey: credential === service ? service : anon, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10000) });
  const text = await response.text();
  let value; try { value = JSON.parse(text); } catch { value = text; }
  return { status: response.status, value };
}
async function rest(table, body, method) {
  const value = await call('/rest/v1/' + table, body, service, method);
  if (value.status >= 300) throw new Error('FIXTURE_REST_' + table.split('?')[0] + '_' + value.status + '_' + JSON.stringify(value.value));
  return value.value;
}
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const member = id(2), peer = id(3), post = id(10), photo = id(11), report = id(20), block = id(30);
const fingerprint = async () => {
  const values = {};
  for (const table of ['posts', 'profile_photos', 'reports', 'blocks', 'user_locations', 'event_categories',
    'admin_actions', 'moderation_status_events', 'content_moderation_queue', 'media_assets',
    'media_moderation_decisions', 'profile_photo_reviews']) values[table] = await rest(table + '?select=*&order=' + (table === 'user_locations' ? 'user_id' : 'id'));
  return await sha(JSON.stringify(values));
};

Deno.serve(async request => {
  const url = new URL(request.url);
  let upstream;
  if (url.pathname.startsWith('/auth/v1/')) upstream = 'http://127.0.0.1:9999' + url.pathname.slice(8) + url.search;
  if (url.pathname.startsWith('/rest/v1/')) upstream = 'http://127.0.0.1:3000' + url.pathname.slice(8) + url.search;
  if (upstream) {
    const response = await fetch(new Request(upstream, request));
    traces.push({ path: url.pathname, status: response.status });
    return response;
  }
  const name = url.pathname.slice('/functions/v1/'.length);
  if (!config.endpoints.includes(name)) return new Response(null, { status: 404 });
  let worker = workers.get(name);
  if (!worker) {
    worker = await EdgeRuntime.userWorkers.create({ servicePath: '/tmp/c03/' + name, memoryLimitMb: 128,
      workerTimeoutMs: 120000, cpuTimeSoftLimitMs: 3000, cpuTimeHardLimitMs: 5000,
      noModuleCache: true, noNpm: true, allowRemoteModules: false, forceCreate: true,
      envVars: [['SUPABASE_URL', base], ['SUPABASE_SERVICE_ROLE_KEY', service], ['SUPABASE_ANON_KEY', anon]],
      permissions: { allow_all: false, deny_env: null, allow_env: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY'],
        deny_net: null, allow_net: ['127.0.0.1:9000'], deny_ffi: [], deny_read: [], deny_run: [], deny_sys: [], deny_write: [] } });
    workers.set(name, worker);
  }
  return await worker.fetch(request);
});

async function run() {
  const health = await call('/auth/v1/health'); check(health.status === 200, 'Real GoTrue health endpoint');
  const password = crypto.randomUUID() + '!Test';
  const created = await call('/auth/v1/signup', { email: 'role-fixture@example.invalid', password }, anon);
  check(created.status === 200, 'Ephemeral ordinary Auth identity created without email delivery');
  const signed = await call('/auth/v1/token?grant_type=password', { email: 'role-fixture@example.invalid', password }, anon);
  check(signed.status === 200 && signed.value.access_token, 'Password grant returns a real Auth-issued JWT');
  const access = signed.value.access_token, actor = signed.value.user.id;
  const claim = JSON.parse(atob(access.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')));
  check(claim.role === 'authenticated' && claim.sub === actor && claim.exp > Date.now() / 1000 + 300,
    'User JWT is an unexpired authenticated role, not a fabricated admin token');
  await rest('profiles', [{ user_id: actor, role: 'super_admin', status: 'active', is_synthetic_user: false },
    ...[member, peer].map(user_id => ({ user_id, role: 'member', status: 'active', is_synthetic_user: false }))]);
  await rest('posts', { id: post, status: 'approved', author_id: member, user_id: member, body: 'Isolated fixture' });
  await rest('profile_photos', { id: photo, status: 'approved', user_id: member, media_asset_id: id(50) });
  await rest('media_assets', { id: id(50), status: 'approved' });
  await rest('profile_photo_reviews', { profile_photo_id: photo, status: 'pending' });
  await rest('reports', { id: report, status: 'pending', reporter_id: member, target_type: 'post', target_id: post, reason: 'Fixture' });
  await rest('blocks', { id: block, blocker_id: member, blocked_id: peer });
  const cases = [
    { label: 'content', endpoint: 'admin-moderate-content', operation: 'content', command: { targetType: 'post', targetId: post, status: 'hidden' } },
    { label: 'report', endpoint: 'moderate-report', operation: 'report', command: { reportId: report, status: 'approved' } },
    { label: 'safety', endpoint: 'admin-update-safety-data', operation: 'safety', command: { action: 'deactivate_block', blockId: block } },
    { label: 'photo', endpoint: 'admin-moderate-content', operation: 'content', command: { targetType: 'profile_photo', targetId: photo, status: 'hidden' } },
    { label: 'master-edit', endpoint: 'admin-upsert-master-data', operation: 'master', edit: { table: 'event_categories', id: null, values: { slug: 'isolated-role', label: 'Fixture', active: false } } },
    { label: 'profile-edit', endpoint: 'admin-update-profile-data', operation: 'profile', edit: { section: 'location', userId: member, values: { source: 'admin' } } },
    { label: 'content-edit', endpoint: 'admin-update-content-data', operation: 'content', edit: { targetType: 'post', targetId: post, values: { body: 'Isolated updated' } } },
  ];
  for (const row of cases) {
    const requestId = crypto.randomUUID();
    if (row.command) {
      const prepared = await call('/functions/v1/' + row.endpoint, { phase: 'prepare', command: row.command }, access);
      check(prepared.status === 200 && prepared.value.data.version, row.label + ': real Auth/Edge/SQL prepare allowed');
      row.body = { phase: 'execute', command: row.command, requestId, expectedVersion: prepared.value.data.version };
    } else row.body = { ...row.edit, phase: 'execute', requestId };
    const response = await call('/functions/v1/' + row.endpoint, row.body, access);
    check(response.status === 200 && response.value.data.requestId === requestId, row.label + ': real HTTP transaction allowed');
    row.receiptSha256 = await sha(JSON.stringify(response.value));
  }
  check((await rest('admin_actions?select=id')).length === 7, 'Seven allowed transactions have seven audits');
  const before = await fingerprint();
  const profileBefore = (await rest('profiles?user_id=eq.' + actor))[0];
  await rest('profiles?user_id=eq.' + actor, { role: 'member' }, 'PATCH');
  const profileAfter = (await rest('profiles?user_id=eq.' + actor))[0];
  check(equal({ ...profileBefore, role: 'member' }, profileAfter), 'Only the ephemeral fixture profile role changed');
  const stillAuthenticated = await call('/auth/v1/user', undefined, access);
  check(stillAuthenticated.status === 200 && stillAuthenticated.value.id === actor && claim.exp > Date.now() / 1000,
    'The same JWT still authenticates after the committed role transition');
  for (const row of cases) {
    const denied = await call('/functions/v1/' + row.endpoint, row.body, access);
    const code = row.command ? 'C03_DENIED' : 'C03_EDIT_DENIED';
    check(denied.status === 403 && denied.value.code === code, row.label + ': previous successful request/receipt denied after role loss');
    const fresh = await call('/functions/v1/' + row.endpoint, row.command
      ? { phase: 'prepare', command: row.command } : { ...row.body, requestId: crypto.randomUUID() }, access);
    check(fresh.status === 403 && fresh.value.code === code, row.label + ': new operation denied after role loss');
    if (!row.command) {
      const receipt = await call('/functions/v1/' + row.endpoint, { phase: 'receipt', requestId: row.body.requestId }, access);
      check(receipt.status === 403 && receipt.value.code === code, row.label + ': receipt lookup denied after role loss');
    }
    const rpc = row.command ? 'admin_execute_moderation' : 'admin_execute_data_edit';
    const args = row.command ? { actor_id_value: actor, operation_value: row.operation, command_value: row.command,
      request_id_value: row.body.requestId, expected_version_value: row.body.expectedVersion }
      : { actor_id_value: actor, operation_value: row.operation, request_id_value: row.body.requestId, command_value: null };
    const direct = await call('/rest/v1/rpc/' + rpc, args);
    check(direct.status === 403 && direct.value.code === '42501', row.label + ': SQL independently denies former actor through real PostgREST');
    const unprivileged = await call('/rest/v1/rpc/' + rpc, args, access);
    check(unprivileged.status === 403 && unprivileged.value.code === '42501', row.label + ': user cannot invoke service-only transaction directly');
  }
  check(await fingerprint() === before, 'Denied requests leave all fixture product rows and audits unchanged');
  check(traces.filter(t => t.path === '/auth/v1/user' && t.status === 200).length >= 20,
    'Actual product guards repeatedly validated the issued JWT with real Auth');
  console.log('C03_AUTH_RESULT ' + JSON.stringify({ status: 'PASS_REAL_AUTH_ROLE_TRANSITION_ISOLATED',
    checks, authVersion: health.value.version, runtime: Deno.version, accessTokenSha256: await sha(access),
    jwtUnchangedAcrossTransition: true, jwtRole: claim.role, fixtureRoleBefore: 'super_admin', fixtureRoleAfter: 'member',
    sourceChecks: cases.map(row => ({ label: row.label, endpoint: row.endpoint, receiptSha256: row.receiptSha256 })),
    httpEvidence: { authUserSuccesses: traces.filter(t => t.path === '/auth/v1/user' && t.status === 200).length,
      rpcDenials: traces.filter(t => t.path.startsWith('/rest/v1/rpc/') && t.status === 403).length },
    productFingerprintUnchangedDuringDenial: true, hostedAccountsAccessed: 0 }));
}
run().catch(error => console.log('C03_AUTH_RESULT ' + JSON.stringify({ status: 'FAIL_ISOLATED_AUTH_TRANSITION', checks, error: error.message })));
