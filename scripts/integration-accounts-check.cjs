const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const base = loadSource('packages/shared/src/integrationAssurance.ts');
const api = loadSource('packages/shared/src/integrationAccounts.ts', { globals: { URL, Date }, imports: { './integrationAssurance': base } });
const plain = x => JSON.parse(JSON.stringify(x));
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const target = { projectRef: 'a'.repeat(20), environment: 'staging' }, actor = id(1);
const fixture = { ...plain(api.blankIntegrationAccount(id(2))), name: 'Staging fixture', accountEmail: 'fixture@example.invalid',
  project: 'Example staging', loginMethod: 'email', links: [{ kind: 'portal', url: 'https://supabase.com/dashboard' }] };
const checks = [];
let seq = 100;
const cmd = (record = fixture, expectedRevision = 0) => ({ operationId: id(seq++), expectedRevision, record });
const output = path.resolve('docs/verification/c01-account-register-2026-11-17/local-contract.json');
async function main() {
  const db = new PGlite(); await db.waitReady;
  const test = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated,anon,service_role;
      create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
      create type public.user_role as enum ('member','admin','super_admin');
      create table public.profiles(user_id uuid primary key,role public.user_role,status text,deleted_at timestamptz,is_synthetic_user boolean);
      insert into public.profiles values ('${actor}','super_admin','active',null,false);
      create table public.admin_actions(admin_id uuid,action text,target_type text,metadata jsonb);`);
    await db.exec(fs.readFileSync('supabase/migrations/202607100034_active_real_admin_gate.sql','utf8'));
    await db.exec(fs.readFileSync('supabase/candidates/c01-integration-assurance/storage.sql','utf8'));
    await db.query('insert into c01_integration_assurance.target(project_ref,environment) values($1,$2)', [target.projectRef,target.environment]);
    const baseline = JSON.stringify((await db.query('select * from c01_integration_assurance.integrations order by integration_id')).rows);
    await db.exec(fs.readFileSync('supabase/candidates/c01-integration-assurance/accounts.sql','utf8'));
    const request = async (sql, args, role = 'authenticated', account = actor) => {
      await db.query('begin');
      try {
        await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({ sub: account, role, aal: 'aal1' })]);
        assert.ok(['authenticated','anon','service_role'].includes(role)); await db.query('set local role ' + role);
        const result = await db.query(sql,args); await db.query('commit'); return result.rows[0]?.value;
      } catch (error) { await db.query('rollback'); throw error; }
    };
    const read = (scope = target, before = null, role, account) => request('select public.admin_read_integration_accounts($1::jsonb,$2::integer) value', [JSON.stringify(scope),before], role, account);
    const write = (command, scope = target, role, account) => request('select public.admin_record_integration_account($1::jsonb,$2::jsonb) value',[JSON.stringify(scope),JSON.stringify(command)],role,account);
    const reject = (promise, code = '22023') => assert.rejects(promise, e => e.code === code && !e.message.includes('fixture@example.invalid'));
    await test('Private extension starts empty; nine existing records are preserved', async () => {
      const snapshot = api.readAccountSnapshot(await read(), target);
      assert.equal(snapshot.records.length,0); assert.equal(snapshot.revision,0);
      assert.equal(JSON.stringify((await db.query('select * from c01_integration_assurance.integrations order by integration_id')).rows),baseline);
    });
    await test('Superadmin may save/read account metadata at AAL1; receipt and history match', async () => {
      const command = api.readAccountCommand(cmd(),target);
      assert.equal(api.readAccountReceipt(await write(command),target,command).revision,1);
      const snapshot = api.readAccountSnapshot(await read(),target);
      assert.deepEqual(plain(snapshot.records[0]), fixture); assert.equal(snapshot.history[0].recordedBy,actor);
    });
    await test('Lost acknowledgement replays once; altered operation payload is rejected', async () => {
      const command = cmd({...fixture,name:'Changed label'},1);
      const first = await write(command); assert.deepEqual(await write(command),first);
      await reject(write({...command,record:{...fixture,name:'Different'}}),'40001');
      assert.equal((await read()).revision,2);
    });
    await test('Stale revisions and wrong environments cannot overwrite metadata', async () => {
      await reject(write(cmd(fixture,0)),'40001');
      for (const scope of [null,{}, {...target,environment:'production'}, {...target,projectRef:'b'.repeat(20)}, {...target,extra:true}]) {
        await reject(read(scope)); await reject(write(cmd(fixture,2),scope));
      }
      assert.equal((await read()).revision,2);
    });
    await test('Member, ordinary admin, disabled admin, guest and service role cannot read or write private contacts', async () => {
      for (const patch of ["role='admin'","role='member'","status='suspended'","deleted_at=now()","is_synthetic_user=true"]) {
        await db.query('update public.profiles set '+patch);
        await reject(read(),'42501'); await reject(write(cmd(fixture,2)),'42501');
        await db.query("update public.profiles set role='super_admin',status='active',deleted_at=null,is_synthetic_user=false");
      }
      for (const role of ['anon','service_role']) { await reject(read(target,null,role,null),'42501'); await reject(write(cmd(fixture,2),target,role,null),'42501'); }
      await reject(read(target,null,'authenticated',id(999)),'42501');
      for (const table of ['accounts','account_state','account_events']) await reject(request(`select * from c01_integration_assurance.${table}`,[]),'42501');
    });
    await test('RLS and exact RPC grants protect all three new tables', async () => {
      const rows = (await db.query("select relname,relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='c01_integration_assurance' and relname in ('accounts','account_state','account_events')")).rows;
      assert.equal(rows.length,3); assert.ok(rows.every(row=>row.relrowsecurity));
      for (const name of ['admin_read_integration_accounts','admin_record_integration_account']) {
        const fn=(await db.query('select prosecdef,proconfig from pg_proc where proname=$1',[name])).rows[0];
        assert.equal(fn.prosecdef,true); assert.ok(fn.proconfig.includes('search_path=""'));
      }
    });
    await test('Private fields do not enter the general admin audit or legacy read contract', async () => {
      const audit=JSON.stringify((await db.query('select * from public.admin_actions')).rows);
      assert.ok(!audit.includes('fixture@example.invalid')); assert.ok(!audit.includes('Changed label'));
      await db.query("update public.profiles set role='admin'");
      const old = await request("select public.admin_read_integration_assurance($1::jsonb,'supabase',null) value",[JSON.stringify(target)]);
      assert.ok(!JSON.stringify(old).includes('fixture@example.invalid'));
      await db.query("update public.profiles set role='super_admin'");
    });
    const badLinks = [
      'javascript:alert(1)','https://supabase.com.evil.test/','https://user@supabase.com/','https://supabase.com/?token=secret',
      'https://supabase.com/#secret','https://supabase.com/%2fsecret','https://supabase.com:443/','https://SUPABASE.com/',
      'https://supabase.com/../auth/v1/verify','https://supabase.com/auth/v1/verify', 'https://supabase.com/object/sign/file',
      'http://supabase.com/','https://127.0.0.1/','https://supabase.com/\\evil','https://supabase.com/\n',
      'https://b'.padEnd(28,'b')+'.supabase.co/'
    ];
    await test('Unsafe URLs fail in both TypeScript and SQL without server fetching', async () => {
      for (const url of badLinks) {
        const record={...fixture,links:[{kind:'api',url}]};
        assert.throws(()=>api.readIntegrationAccount(record,target),undefined,url); await reject(write(cmd(record,2)));
      }
      const wrong={...fixture,links:[{kind:'local',url:'http://localhost:99999/'}]};
      assert.throws(()=>api.readIntegrationAccount(wrong,target)); await reject(write(cmd(wrong,2)));
    });
    await test('Unknown fields, credentials, malformed emails/dates and false no-account identities fail in both boundaries', async () => {
      const bad = [ {...fixture,extra:true},{...fixture,name:''},{...fixture,accountEmail:'x\ny@example.invalid'},
        {...fixture,accountEmail:'not-an-email'}, {...fixture,loginMethod:'no_account'}, {...fixture,secretStoreRef:'ghp_fixture'},
        {...fixture,purpose:'Bearer fixture'}, {...fixture,role:'-----BEGIN ' + 'PRIVATE KEY-----'}, {...fixture,name:'A\u202eB'},
        {...fixture,verifiedOn:'2026-02-30'}, {...fixture,expiryState:'date'}, {...fixture,expiresOn:'2027-01-01'},
        {...fixture,evidencePath:'docs/verification/../private.json'}, {...fixture,links:[fixture.links[0],fixture.links[0]]},
        {...fixture,links:[null]}, {...fixture,provider:'unlisted'}, {...fixture,name:5}, {...fixture,username:'eyJhbGci.abc.def'} ];
      for (const record of bad) { assert.throws(()=>api.readIntegrationAccount(record,target)); await reject(write(cmd(record,2))); }
      assert.equal((await read()).revision,2);
    });
    await test('Provider catalog, project queries, localhost and target-bound API links are accepted without activation', async () => {
      for (const provider of Object.keys(api.accountProviders)) {
        const record={...fixture,id:id(seq++),provider,links:[],accountEmail:null,loginMethod:'no_account'};
        const current=(await read()).revision; api.readIntegrationAccount(record,target); await write(cmd(record,current));
      }
      const links=[{kind:'api',url:`https://${target.projectRef}.supabase.co/rest/v1`},{kind:'local',url:'http://localhost:3019/admin'}];
      const record={...fixture,links}; api.readIntegrationAccount(record,target); await write(cmd(record,(await read()).revision));
      const google={...fixture,provider:'google',links:[{kind:'project',url:'https://console.cloud.google.com/apis/credentials?project=kurdlove'}]};
      api.readIntegrationAccount(google,target); await write(cmd(google,(await read()).revision));
    });
    await test('Multiple accounts, archival and complete bounded history preserve records', async () => {
      const archived={...fixture,status:'retired'};
      await write(cmd(archived,(await read()).revision));
      const snapshot=api.readAccountSnapshot(await read(),target);
      assert.equal(snapshot.records.find(row=>row.id===fixture.id).status,'retired'); assert.ok(snapshot.records.length>1);
      assert.equal(snapshot.history.length,20); assert.ok(snapshot.nextBeforeRevision);
      const older=api.readAccountSnapshot(await read(target,snapshot.nextBeforeRevision),target,snapshot.nextBeforeRevision);
      assert.equal(older.history.at(-1).revision,1); assert.equal(older.nextBeforeRevision,null);
      assert.equal((await db.query('select count(*)::int n from public.profiles')).rows[0].n,1);
      assert.equal(JSON.stringify((await db.query('select * from c01_integration_assurance.integrations order by integration_id')).rows),baseline);
    });
    await test('Access disable preserves new history and the existing assurance contract', async () => {
      const before=JSON.stringify((await db.query('select * from c01_integration_assurance.account_events order by revision')).rows);
      await db.exec(fs.readFileSync('supabase/candidates/c01-integration-assurance/accounts-disable.sql','utf8'));
      await reject(read(),'42501'); await reject(write(cmd(fixture,0)),'42501');
      assert.equal(JSON.stringify((await db.query('select * from c01_integration_assurance.account_events order by revision')).rows),before);
      await request("select public.admin_read_integration_assurance($1::jsonb,'supabase',null) value",[JSON.stringify(target)]);
      assert.equal(JSON.stringify((await db.query('select * from c01_integration_assurance.integrations order by integration_id')).rows),baseline);
    });
    fs.mkdirSync(path.dirname(output),{recursive:true});
    fs.writeFileSync(output,JSON.stringify({task:'C01',localOnly:true,engine:'PGlite isolated PostgreSQL',checks,
      liveAccountsOrMigrationsChanged:false,legacyDataPreserved:true,uiOrHostedAcceptance:false},null,2)+'\n');
  } finally { await db.close(); }
}
main().catch(error=>{ console.error(error); process.exitCode=1; });
