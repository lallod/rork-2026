const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const esbuild = require('esbuild'), ts = require('typescript');
const { DISTRO, IMAGE, verifyHostMounts } = require('./c05-isolated-runtime-check.cjs');
const { id } = require('./admin-language-workflow-fixture.cjs');
const ROOT = path.resolve(__dirname, '..'), DIR = 'supabase/candidates/c02-language-release/';
const PROJECT = 'jajzwkfwuoxkvisvznet', scope = 'a'.repeat(64), actor = id(1);
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const sourceFiles = [DIR + 'apiKeys.sql', DIR + 'apiKeyMaintenance.ts', DIR + 'apiAccess.sql', DIR + 'apiCommit.sql',
  DIR + 'storage.sql', 'supabase/candidates/c02-language-drafts/schema.sql', 'supabase/candidates/c02-language-drafts/read.sql',
  'scripts/language-release-key-lifecycle-check.cjs'];

function run(args, input, allowFailure = false) {
  const result = spawnSync('wsl.exe', ['--distribution', DISTRO, '--exec', ...args],
    { input, windowsHide: true, timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  if (!allowFailure && (result.error || result.status !== 0)) throw new Error('ISOLATED_KEY_CHECK_COMMAND_FAILED');
  return { status: result.status, text: result.stdout?.toString().trim() || '', error: result.stderr?.toString() || '' };
}
async function main() {
  assert.deepEqual(process.argv.slice(2, 4), ['--run', '--attempt']);
  assert.equal(process.argv.length, 5); assert.match(process.argv[4], /^[1-9][0-9]?$/);
  const output = path.join(ROOT, `docs/verification/c02-key-lifecycle-2026-10-22/attempt-${process.argv[4]}.json`);
  assert.equal(fs.existsSync(output), false, 'Earlier attempts are retained');
  const startedAt = new Date().toISOString(), checks = [], runId = crypto.randomUUID(), locks = new Set(), children = new Set();
  const keys = Array.from({ length: 6 }, () => crypto.randomBytes(32));
  let database, failure, metadata, installationDiagnostic, sequence = 30000;
  const build = { scope, sourceHash: 'b'.repeat(64), appVersion: '1.0.0', locale: 'ckb-IQ', direction: 'rtl', fallbackLocale: 'en-US',
    fontId: 'fixture', publicOrigin: 'https://fixture.invalid', sources: ['Hello'] };
  const compiled = esbuild.buildSync({ entryPoints: [path.join(ROOT, DIR, 'apiKeyMaintenance.ts')], bundle: true,
    write: false, platform: 'node', format: 'cjs', target: 'node22', logLevel: 'silent' });
  const module = { exports: {} }; new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(require, module, module.exports);
  const { maintainLanguageProducerKey: maintain, generateLanguageProducerKey: generate } = module.exports;
  const check = async (name, action) => {
    const start = Date.now();
    try { await action(); checks.push({ name, status: 'PASS', durationMs: Date.now() - start }); }
    catch { checks.push({ name, status: 'FAIL' }); throw new Error('KEY_LIFECYCLE_CHECK_FAILED'); }
    console.log(JSON.stringify({ check: checks.length, name, status: 'PASS' }));
  };
  const preflight = { database: 'postgres', role: 'postgres', project: PROJECT, read_only: 'off', statements: 'none',
    error_statements: 'panic', parameters: '0', error_parameters: '0', audit_parameters: 'off', tls: true };
  const command = (operation, keyId, expectedActiveId = null) => ({ scope, requestId: id(sequence++), operation,
    keyId, expectedActiveId, reasonCode: 'ISOLATED_KEY_TEST' });
  const receipt = input => ({ format: 'kurdlove.language-key-receipt.v1', scope: input.scope, requestId: input.requestId,
    operation: input.operation, keyId: input.keyId, previousActiveId: input.expectedActiveId,
    activeId: input.operation === 'activate' ? input.keyId : input.operation === 'revoke' && input.keyId === input.expectedActiveId ? null : input.expectedActiveId,
    reasonCode: input.reasonCode, recordedAt: new Date().toISOString() });
  const psql = ['psql', '-X', '-h', '/tmp', '-U', 'postgres', '-d', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'];
  const sql = (text, fail = false) => run(['docker', 'exec', '-i', database, ...psql], text, fail);
  const scalar = text => JSON.parse(sql(text).text);
  const setupSession = `set kurdlove.c02.target_ref='${PROJECT}'; set log_statement='none'; set log_min_error_statement='panic';
    set log_parameter_max_length=0; set log_parameter_max_length_on_error=0;`;
  const statement = (input, key) => `select language_release_api_private.manage_key(${quote(input.scope)},${quote(input.requestId)},
    ${quote(input.operation)},${quote(input.keyId)},${input.expectedActiveId ? quote(input.expectedActiveId) : 'null'},
    ${quote(input.reasonCode)},${key ? `decode('${key.toString('hex')}','hex')` : 'null'});`;
  const mutate = (input, key) => JSON.parse(sql(setupSession + statement(input, key)).text);
  const reject = (input, key, code) => {
    const result = sql(setupSession + statement(input, key), true);
    assert.notEqual(result.status, 0); assert.ok(result.error.includes(code), 'Expected fixed database rejection code');
  };
  const state = () => scalar(`select jsonb_build_object('keys',(select coalesce(jsonb_agg(jsonb_build_object(
    'id',key_id,'enabled',enabled,'lifecycle',lifecycle,'scrubbed',secret=decode(repeat('00',32),'hex')) order by key_id),'[]'::jsonb)
    from language_release_api_private.producer_keys),'events',(select count(*) from language_release_api_private.key_events),
    'releaseAudit',(select count(*) from language_release_private.audit),'releaseReceipts',(select count(*) from language_release_private.receipts),
    'head',(select value from language_release_private.heads where scope='${scope}'));`);
  const launch = text => new Promise((resolve, rejectPromise) => {
    const child = spawn('wsl.exe', ['--distribution', DISTRO, '--exec', 'docker', 'exec', '-i', database, ...psql],
      { windowsHide: true, timeout: 20000 });
    children.add(child); let output = '', error = '';
    child.stdout.on('data', bytes => { output += bytes; }); child.stderr.on('data', bytes => { error += bytes; });
    child.stdin.on('error', () => {}); child.on('error', rejectPromise);
    child.on('close', status => { children.delete(child); resolve({ status, text: output.trim(), error }); });
    child.stdin.end(text);
  });
  const hold = async text => {
    const child = spawn('wsl.exe', ['--distribution', DISTRO, '--exec', 'docker', 'exec', '-i', database, ...psql],
      { windowsHide: true, timeout: 20000 });
    let readyResolve, doneResolve, output = '';
    const ready = new Promise(resolve => { readyResolve = resolve; }), done = new Promise(resolve => { doneResolve = resolve; });
    const timer = setTimeout(() => readyResolve(false), 10000);
    child.stdout.on('data', bytes => { output += bytes; if (output.includes('KEY_LOCK_READY')) readyResolve(true); });
    child.stderr.resume(); child.stdin.on('error', () => {});
    child.on('error', () => readyResolve(false)); child.on('close', code => { readyResolve(false); doneResolve(code); });
    const lock = { async release(commit = true) { child.stdin.end(commit ? 'commit;\n' : 'rollback;\n');
      assert.equal(await done, 0); locks.delete(lock); }, kill() { child.kill(); } };
    locks.add(lock); child.stdin.write('begin;\n' + setupSession + text + '\n\\echo KEY_LOCK_READY\n');
    const ok = await ready; clearTimeout(timer); assert.equal(ok, true); return lock;
  };
  const waitBlocked = async count => {
    const until = Date.now() + 2500;
    while (Date.now() < until) {
      const rows = scalar(`select coalesce(jsonb_agg(pid),'[]'::jsonb) from pg_stat_activity
        where datname='postgres' and pid<>pg_backend_pid() and cardinality(pg_blocking_pids(pid))>0;`);
      if (rows.length >= count) return rows; await delay(40);
    }
    throw new Error('KEY_TEST_LOCK_NOT_OBSERVED');
  };
  const signedRead = (keyIndex, keyId) => {
    const now = Math.floor(Date.now() / 1000), exp = now + 120;
    const payload = JSON.stringify({ format: 'kurdlove.language-release-read.v1', keyId, issuedAt: now, expiresAt: now + 60,
      actorId: actor, actorExpiresAt: exp, request: { operation: 'state', scope } });
    const proof = crypto.createHmac('sha256', keys[keyIndex]).update('KurdLove/C02/read/v1\n').update(payload).digest('hex');
    return `begin; set local role authenticated; set local request.jwt.claims=${quote(JSON.stringify({ sub: actor, role: 'authenticated', exp, aal: 'aal1' }))};
      select public.admin_language_release_read(${quote(payload)},${quote(proof)}); commit;`;
  };
  try {
    await check('Strict TypeScript and fresh 256-bit key material without output or persistent storage', () => {
      const program = ts.createProgram([path.join(ROOT, DIR, 'apiKeyMaintenance.ts')], { noEmit: true, strict: true,
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, moduleResolution: ts.ModuleResolutionKind.Node10,
        allowImportingTsExtensions: true, skipLibCheck: true, types: ['node'],
        typeRoots: [path.resolve(path.dirname(require.resolve('@types/node/package.json', { paths: [path.join(ROOT, 'apps/api')] })), '..')] });
      assert.equal(ts.getPreEmitDiagnostics(program).length, 0);
      const a = generate(), b = generate(); assert.equal(a.key.length, 32); assert.equal(b.key.length, 32);
      assert.ok(a.keyId !== b.keyId && !a.key.equals(b.key)); a.key.fill(0); b.key.fill(0);
    });
    await check('Operator rejects malformed commands and key sizes before connecting', async () => {
      const input = command('stage', id(10)), connection = { query() { throw new Error('MUST_NOT_CONNECT'); } };
      for (const value of [{ ...input, extra: true }, { ...input, operation: 'enable-all' }, { ...input, scope: 'production' },
        { ...input, reasonCode: 'private content\n' }, { ...input, keyId: 'bad' }]) {
        await assert.rejects(maintain(connection, value, keys[0]), /C02_INVALID_KEY_OPERATION/);
      }
      for (const bytes of [undefined, new Uint8Array(0), new Uint8Array(31), new Uint8Array(32), new Uint8Array(33)])
        await assert.rejects(maintain(connection, input, bytes), /C02_INVALID_KEY_OPERATION/);
      await assert.rejects(maintain(connection, command('activate', id(10)), keys[0]), /C02_INVALID_KEY_OPERATION/);
    });
    await check('Wrong project, identity, TLS or logging settings withhold every secret parameter', async () => {
      for (const change of [{ project: 'other' }, { role: 'service_role' }, { database: 'other' }, { read_only: 'on' },
        { tls: false }, { statements: 'all' }, { error_statements: 'error' }, { parameters: '-1' },
        { error_parameters: '128' }, { audit_parameters: 'on' }]) {
        let calls = 0;
        await assert.rejects(maintain({ async query(_sql, params) { calls++; assert.equal(params, undefined);
          return { rows: [{ ...preflight, ...change }] }; } }, command('stage', id(10)), keys[0]), /C02_KEY_OPERATION_UNAVAILABLE/);
        assert.equal(calls, 1);
      }
    });
    await check('Secret uses a bound byte parameter, command is snapshotted and owned copy is wiped', async () => {
      const input = command('stage', id(10)), expected = { ...input }; let retained;
      const result = await maintain({ async query(text, params) {
        if (!params) { input.keyId = id(999); return { rows: [preflight] }; }
        retained = params[6]; assert.ok(Buffer.isBuffer(retained) && retained.equals(keys[0]));
        assert.ok(!text.includes(keys[0].toString('hex'))); assert.equal(params[3], expected.keyId);
        return { rows: [{ receipt: receipt(expected) }] };
      } }, input, keys[0]);
      assert.equal(result.keyId, expected.keyId); assert.ok(retained.every(byte => byte === 0)); assert.ok(keys[0].some(byte => byte !== 0));
    });
    await check('Lost/malformed replies and thrown secret-bearing errors are fixed, non-retried and wiped', async () => {
      for (const mode of ['throw', 'shape', 'wrong-id', 'secret-field']) {
        const input = command('stage', id(10)); let calls = 0, retained;
        await assert.rejects(maintain({ async query(_sql, params) {
          calls++; if (!params) return { rows: [preflight] }; retained = params[6];
          if (mode === 'throw') throw new Error('PRIVATE_' + keys[0].toString('hex'));
          const row = receipt(input); if (mode === 'wrong-id') row.keyId = id(99);
          if (mode === 'secret-field') row.secret = keys[0].toString('hex');
          return { rows: mode === 'shape' ? [] : [{ receipt: row }] };
        } }, input, keys[0]), /^Error: C02_KEY_OPERATION_UNCONFIRMED$/);
        assert.equal(calls, 2); assert.ok(retained.every(byte => byte === 0));
      }
    });
    verifyHostMounts(JSON.parse(run(['findmnt', '-J', '-o', 'FSTYPE,TARGET,SOURCE,OPTIONS']).text));
    const daemon = JSON.parse(run(['cat', '/etc/docker/daemon.json']).text);
    assert.equal(daemon.bridge, 'none'); assert.equal(daemon.iptables, false); assert.equal(daemon['ip-forward'], false);
    assert.ok(JSON.parse(run(['docker', 'image', 'inspect', IMAGE]).text)[0].RepoDigests.includes(IMAGE));
    database = run(['docker', 'create', '--name', `c02-key-${runId}`, '--label', `kurdlove.c02.key-lifecycle=${runId}`,
      '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges=true',
      '--tmpfs', '/tmp:rw,nosuid,nodev,mode=1777,size=536870912', '--memory', '1g', '--memory-swap', '1g',
      '--pids-limit', '128', '--cpus', '2', '--restart', 'no', '--log-driver', 'none', '--no-healthcheck',
      '--user', 'postgres', '--entrypoint', '/bin/sleep', IMAGE, '1800']).text;
    const container = JSON.parse(run(['docker', 'inspect', database]).text)[0];
    assert.equal(container.HostConfig.NetworkMode, 'none'); assert.equal(container.HostConfig.Privileged, false);
    assert.equal(container.HostConfig.ReadonlyRootfs, true); assert.equal(container.Config.User, 'postgres');
    assert.deepEqual(container.HostConfig.CapDrop, ['ALL']); assert.ok(container.HostConfig.SecurityOpt.includes('no-new-privileges=true'));
    assert.ok(container.Mounts.every(m => m.Type === 'tmpfs')); assert.ok(!container.HostConfig.Binds?.length);
    assert.equal(Object.keys(container.HostConfig.PortBindings || {}).length, 0);
    run(['docker', 'start', database]);
    run(['docker', 'exec', database, 'initdb', '-D', '/tmp/pg', '-U', 'postgres', '--auth=trust', '--no-sync']);
    run(['docker', 'exec', database, 'pg_ctl', '-D', '/tmp/pg', '-l', '/tmp/pg.log', '-o',
      '-c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c max_connections=24 -c log_statement=none -c log_min_error_statement=panic -c log_parameter_max_length=0 -c log_parameter_max_length_on_error=0', '-w', 'start']);
    sql(`create role anon; create role authenticated; create role service_role; create schema auth; create schema extensions;
      create extension pgcrypto with schema extensions;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
      create table public.profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean);
      create table public.admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid references public.profiles(user_id),
        action text not null,target_type text,target_id uuid,metadata jsonb not null default '{}',created_at timestamptz not null default now());
      insert into public.profiles values('${actor}','super_admin','active',null,false);`);
    for (const file of sourceFiles.filter(file => file.endsWith('.sql') && !file.endsWith('apiKeys.sql')).sort((a, b) =>
      ['schema.sql','read.sql','storage.sql','apiCommit.sql','apiAccess.sql'].indexOf(path.basename(a)) -
      ['schema.sql','read.sql','storage.sql','apiCommit.sql','apiAccess.sql'].indexOf(path.basename(b)))) sql(fs.readFileSync(path.join(ROOT, file)));
    await check('Installation requires explicit staging binding and no pre-existing keys', () => {
      assert.notEqual(sql(fs.readFileSync(path.join(ROOT, DIR, 'apiKeys.sql')), true).status, 0);
      sql(`insert into language_release_private.scopes(scope,build,enabled) values('${scope}',${quote(JSON.stringify(build))},false);
        insert into language_release_api_private.producer_keys(scope,key_id,secret) values('${scope}','${id(999)}',decode('${keys[5].toString('hex')}','hex'));`);
      const occupied = sql(setupSession + fs.readFileSync(path.join(ROOT, DIR, 'apiKeys.sql')), true);
      assert.notEqual(occupied.status, 0); assert.ok(occupied.error.includes('C02_EXISTING_KEYS_REQUIRE_SEPARATE_REVIEW'));
      sql(`delete from language_release_api_private.producer_keys where scope='${scope}' and key_id='${id(999)}';
        delete from language_release_private.scopes where scope='${scope}';`);
      const installation = sql(setupSession + fs.readFileSync(path.join(ROOT, DIR, 'apiKeys.sql')), true);
      if (installation.status !== 0) installationDiagnostic = installation.error.split(/\r?\n/).filter(line => line.startsWith('ERROR:')).join('\n');
      assert.equal(installation.status, 0);
      assert.equal(scalar('select to_json(count(*)) from language_release_api_private.producer_keys'), 0);
    });
    sql(`insert into language_release_private.scopes(scope,build,enabled) values('${scope}',${quote(JSON.stringify(build))},true);
      insert into language_release_private.heads(scope,value) values('${scope}',${quote(JSON.stringify({ sequence: 0, release: { scope, active: null, fallback: null } }))});
      grant execute on function public.admin_language_release_read(text,text) to authenticated;`);
    metadata = { postgres: scalar("select to_json(current_setting('server_version'))"), image: IMAGE,
      isolation: { externalNetwork: false, hostMounts: 0, publishedPorts: 0, persistentVolumes: 0, nonRoot: true, readOnlyRoot: true } };
    await check('Members, service and every language runtime role cannot manage keys or inspect key history', () => {
      for (const role of ['anon','authenticated','service_role','language_release_executor','language_release_api_owner','language_release_api_reader','language_release_api_evidence']) {
        assert.equal(scalar(`select to_json(has_function_privilege('${role}',
          'language_release_api_private.manage_key(text,uuid,text,uuid,uuid,text,bytea)','EXECUTE'))`), false);
        assert.notEqual(sql(`set role ${role}; select * from language_release_api_private.key_events;`, true).status, 0);
      }
    });
    const staged = command('stage', id(10));
    await check('Staging key is disabled and cannot sign a real read; metadata contains no key bytes', () => {
      const result = mutate(staged, keys[0]); assert.equal(result.activeId, null); assert.equal(state().keys[0].lifecycle, 'staged');
      assert.notEqual(sql(signedRead(0, id(10)), true).status, 0);
      const history = sql('select row_to_json(e) from language_release_api_private.key_events e').text;
      assert.ok(!history.includes(keys[0].toString('hex'))); assert.ok(!JSON.stringify(result).includes('secret'));
    });
    await check('Exact stage replay is idempotent; changed bytes/intent and reused IDs are denied', () => {
      const before = state(); mutate(staged, keys[0]); assert.deepEqual(state(), before);
      reject(staged, keys[1], 'KEY_REQUEST_CONFLICT');
      reject({ ...staged, reasonCode: 'OTHER_TEST' }, keys[0], 'KEY_REQUEST_CONFLICT');
      reject(command('stage', id(10)), keys[0], 'KEY_ID_ALREADY_USED'); assert.deepEqual(state(), before);
    });
    const activated = command('activate', id(10));
    await check('Activation accepts actual signed read, same-ID retry is one event and scope stays unchanged', () => {
      mutate(activated); assert.equal(sql(signedRead(0, id(10))).status, 0);
      const before = state(); mutate(activated); assert.deepEqual(state(), before);
      assert.equal(scalar(`select to_json(enabled) from language_release_private.scopes where scope='${scope}'`), true);
    });
    await check('Stale expected key cannot cut over or insert a new key', () => {
      const before = state(); reject(command('activate', id(11)), undefined, 'KEY_STATE_CHANGED');
      reject(command('stage', id(11)), keys[1], 'KEY_STATE_CHANGED'); assert.deepEqual(state(), before);
    });
    const stagedSecond = command('stage', id(11), id(10)); mutate(stagedSecond, keys[1]);
    await check('Rotation revokes and scrubs old key atomically; only replacement signs accepted requests', () => {
      const replacement = command('activate', id(11), id(10)); mutate(replacement);
      const rows = state().keys; assert.equal(rows.filter(row => row.enabled).length, 1);
      assert.ok(rows.find(row => row.id === id(10)).scrubbed); assert.equal(sql(signedRead(1, id(11))).status, 0);
      assert.notEqual(sql(signedRead(0, id(10)), true).status, 0);
      mutate(staged, keys[0]); mutate(activated); assert.deepEqual(state().keys, rows);
      reject(command('activate', id(10), id(11)), undefined, 'KEY_NOT_STAGED');
    });
    mutate(command('stage', id(12), id(11)), keys[2]); mutate(command('stage', id(13), id(11)), keys[3]);
    await check('Two real competing rotations serialize to one winner, one stale rejection and one event', async () => {
      const before = state(), lock = await hold(`select scope from language_release_private.scopes where scope='${scope}' for update;`);
      const first = launch(setupSession + statement(command('activate', id(12), id(11))));
      const second = launch(setupSession + statement(command('activate', id(13), id(11))));
      const pids = await waitBlocked(2); assert.ok(new Set(pids).size >= 2); await lock.release();
      const results = await Promise.all([first, second]); assert.deepEqual(results.map(row => row.status).sort(), [0, 3]);
      assert.ok(results.find(row => row.status !== 0).error.includes('KEY_STATE_CHANGED'));
      assert.equal(state().events, before.events + 1); assert.equal(state().keys.filter(row => row.enabled).length, 1);
    });
    const active = state().keys.find(row => row.enabled).id, unused = active === id(12) ? id(13) : id(12);
    await check('Revocation waits for an admitted verifier transaction, then old proof is rejected', async () => {
      const index = active === id(12) ? 2 : 3, read = signedRead(index, active);
      const lock = await hold(read.replace(/^begin;/, '').replace(/commit;$/, ''));
      const operation = command('revoke', active, active), pending = launch(setupSession + statement(operation));
      await waitBlocked(1); assert.equal(state().keys.find(row => row.id === active).enabled, true); await lock.release();
      assert.equal((await pending).status, 0); assert.notEqual(sql(signedRead(index, active), true).status, 0);
      const before = state(); mutate(operation); assert.deepEqual(state(), before);
    });
    await check('Retired keys cannot be resurrected and staged unused key may be revoked without activation', () => {
      reject(command('activate', active), undefined, 'KEY_NOT_STAGED');
      reject(command('stage', active), keys[2], 'KEY_ID_ALREADY_USED');
      mutate(command('revoke', unused)); assert.ok(state().keys.every(row => row.scrubbed && !row.enabled));
    });
    await check('Revoked key material cannot be reused under a fresh key ID', () => {
      const before = state(); reject(command('stage', id(14)), keys[0], 'KEY_MATERIAL_ALREADY_USED'); assert.deepEqual(state(), before);
    });
    await check('Audit failure rolls back both secret storage and key event in one real transaction', () => {
      sql(`create function public.c02_key_fail() returns trigger language plpgsql as $$ begin raise exception 'INJECTED'; end $$;
        create trigger c02_key_fail before insert on language_release_api_private.key_events for each row execute function public.c02_key_fail();`);
      const before = state(); reject(command('stage', id(14)), keys[4], 'KEY_MAINTENANCE_UNAVAILABLE'); assert.deepEqual(state(), before);
      sql('drop trigger c02_key_fail on language_release_api_private.key_events; drop function public.c02_key_fail();');
    });
    await check('Audit failure during rotation restores both old active key and staged replacement', () => {
      mutate(command('stage', id(14)), keys[4]); mutate(command('activate', id(14)));
      mutate(command('stage', id(15), id(14)), keys[5]);
      sql(`create function public.c02_key_fail() returns trigger language plpgsql as $$ begin raise exception 'INJECTED'; end $$;
        create trigger c02_key_fail before insert on language_release_api_private.key_events for each row execute function public.c02_key_fail();`);
      const before = state(); reject(command('activate', id(15), id(14)), undefined, 'KEY_MAINTENANCE_UNAVAILABLE'); assert.deepEqual(state(), before);
      assert.equal(sql(signedRead(4, id(14))).status, 0); assert.notEqual(sql(signedRead(5, id(15)), true).status, 0);
      sql('drop trigger c02_key_fail on language_release_api_private.key_events; drop function public.c02_key_fail();');
      mutate(command('revoke', id(15), id(14))); mutate(command('revoke', id(14), id(14)));
    });
    await check('Explicit rollback removes all new key/history writes and history cannot be rewritten', () => {
      const before = state(), temporary = crypto.randomBytes(32);
      try { sql('begin;' + setupSession + statement(command('stage', id(16)), temporary) + 'rollback;'); }
      finally { temporary.fill(0); }
      assert.deepEqual(state(), before);
      for (const action of ['delete from', 'truncate', "update"]) {
        const query = action === 'update' ? "update language_release_api_private.key_events set recorded_by='postgres'" : action + ' language_release_api_private.key_events';
        assert.notEqual(sql(query, true).status, 0);
      }
      assert.deepEqual(state(), before);
    });
    await check('No app release writes, grants, login roles, real accounts or leaked test key values', () => {
      const current = state(); assert.equal(current.releaseAudit, 0); assert.equal(current.releaseReceipts, 0); assert.equal(current.head.sequence, 0);
      assert.equal(scalar("select to_json(count(*)) from pg_roles where rolname like 'language_%' and rolcanlogin"), 0);
      assert.equal(scalar('select to_json(count(*)) from public.profiles'), 1);
      const log = run(['docker', 'exec', database, 'cat', '/tmp/pg.log']).text;
      assert.ok(keys.every(key => !log.includes(key.toString('hex'))));
    });
  } catch (error) { failure = { code: error.message, failedCheck: checks.find(row => row.status === 'FAIL')?.name || 'ISOLATED_SETUP' }; }
  finally {
    for (const lock of locks) lock.kill(); for (const child of children) child.kill();
    keys.forEach(key => key.fill(0));
    if (database) {
      const inspected = JSON.parse(run(['docker', 'inspect', database]).text)[0];
      assert.equal(inspected.Config.Labels['kurdlove.c02.key-lifecycle'], runId);
      run(['docker', 'rm', '-f', database]);
    }
  }
  const report = { format: 'kurdlove.c02-key-lifecycle-check.v1', task: 'C02', startedAt, finishedAt: new Date().toISOString(),
    status: failure ? 'NOT_ACCEPTED' : 'ISOLATED_KEY_LIFECYCLE_PASS', failure, checks, metadata, installationDiagnostic,
    sources: sourceFiles.map(file => ({ file, sha256: sha(fs.readFileSync(path.join(ROOT, file))) })),
    cleanup: { testContainerRemoved: Boolean(database), ownedKeyBuffersCleared: true },
    boundaries: ['Only generated synthetic keys, one synthetic admin fixture and isolated PostgreSQL; no real administrator created.',
      'SQL execution uses stdin literals only for synthetic fixture bytes. Operator parameter/TLS/log preflight uses a controlled connection test double.',
      'No hosted provisioning, verified TLS maintenance connection, provider logging acceptance or external secret-store persistence is claimed.',
      'Scrubbing a revoked database row is not erasure from WAL, snapshots, backups, memory copies or provider logs.',
      'No active endpoint, browser module, environment secret, deployment, production or mobile change. Existing 19 actual-API tests not repeated.'] };
  fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: report.status, passed: checks.filter(row => row.status === 'PASS').length, report: path.relative(ROOT, output), failure }));
  if (failure) process.exitCode = 1;
}
main().catch(() => { console.error('KEY_LIFECYCLE_HARNESS_FAILED'); process.exitCode = 1; });
