const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { sourceManifest, prepare, outputPath } = require('./admin-language-draft-package.cjs');
const { STAGING_REF, packageConnectionOptions, readMigrations } = require('./supabase-stage-chat-package.cjs');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const ROOT = path.resolve(__dirname, '..');
const PREFIX = 'supabase/candidates/c02-language-drafts/';
const APPROVED = Object.freeze({
  'schema.sql': 'b36a2f1f02d66ceb5aaf8b177daa1984711b6aa22d6e0f4ece0fe520e508dbbf',
  'read.sql': '459cd4b93e5984791aba37303fa3f9a2e51ff5fa8c9b26c1c505b71ec2757d17',
});
const DATA_TABLES = Object.freeze(['public.profiles', 'public.admin_actions', 'public.feature_flags',
  'public.release_settings', 'public.release_provider_settings', 'auth.users', 'auth.mfa_factors',
  'supabase_migrations.schema_migrations']);
const STATE_SQL = 'scripts/sql/c02-language-draft-schema-fingerprint.sql';
const BASELINE = 'docs/verification/c02-language-draft-package-2026-10-05/staging/';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const file = name => fs.readFileSync(path.join(ROOT, name));

function candidateBody(name, bytes) {
  assert.equal(hash(bytes), APPROVED[name], 'Only the reviewed candidate bytes may run');
  const sql = bytes.toString('utf8').replace(/\r\n/g, '\n');
  // Exact hashes above bind these two known transaction wrappers, not arbitrary SQL.
  const match = sql.match(/^--[^\n]*\nbegin;\n([\s\S]*)\ncommit;\s*$/);
  assert.ok(match, 'Expected reviewed transaction wrapper');
  assert.doesNotMatch(match[1], /\b(?:commit|rollback|start\s+transaction|prepare\s+transaction)\b/i);
  return match[1];
}
function validateRun(env, argv) {
  assert.equal(argv.length, 3); assert.equal(argv[0], '--rollback-only');
  const out = outputPath(argv.slice(1));
  const options = packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF, 'Explicit staging confirmation required');
  return { out, options };
}
function dependencies(metadata) {
  return Object.fromEntries(['roles','builtins','tables','columns','constraints','triggers','functions',
    'enums','eventTriggers','defaultGrants','postgrestSettings'].map(key => [key,metadata[key]]));
}
function validateBaseline(current, baseline, manifest) {
  assert.equal(hash(JSON.stringify(baseline)), manifest.metadataSha256);
  assert.equal(manifest.projectRef, STAGING_REF);
  assert.equal(current.manifest.prerequisitesPassed, true);
  assert.equal(current.metadata.adminReadiness.activeSuperAdmins, 1);
  assert.deepEqual(dependencies(current.metadata), dependencies(baseline), 'Dependency drift requires review before rehearsal');
  assert.deepEqual(current.manifest.sources, manifest.sources, 'Prepared source identity changed');
}
async function withRollback(db, work) {
  await db.query('begin isolation level repeatable read read write');
  try {
    await db.query("set local lock_timeout='3s'; set local statement_timeout='12s'; set local idle_in_transaction_session_timeout='30s'");
    const identity = (await db.query("select current_database() as database,current_user as role,current_setting('transaction_read_only') as read_only")).rows[0];
    assert.deepEqual(identity, { database: 'postgres', role: 'postgres', read_only: 'off' });
    return await work();
  } finally { await db.query('rollback'); }
}
async function readState(db) {
  await db.query('begin isolation level repeatable read read only');
  try {
    const schema = (await db.query({ text: file(STATE_SQL).toString('utf8'), queryMode: 'extended' })).rows;
    const data = {};
    for (const table of DATA_TABLES) {
      data[table] = (await db.query(`select count(*)::int as count,
        encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') as sha256 from ${table} t`)).rows[0];
    }
    return { schema, data };
  } finally { await db.query('rollback'); }
}
async function candidateAbsent(db) {
  return (await db.query(`select not exists(select 1 from pg_namespace where nspname='language_private')
    and not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read')) as absent`)).rows[0].absent;
}
async function asRole(db, role, claims, operation) {
  assert.ok(['anon','authenticated','service_role'].includes(role));
  await db.query('savepoint c02_identity');
  try {
    await db.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",
      [JSON.stringify(claims),claims.sub || '',claims.role || '']);
    await db.query('set local role ' + role);
    const result = await operation();
    await db.query('reset role');
    await db.query("select set_config('request.jwt.claims','{}',true),set_config('request.jwt.claim','{}',true),set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','',true)");
    await db.query('release savepoint c02_identity');
    return result;
  } catch (error) {
    await db.query('rollback to savepoint c02_identity');
    await db.query('release savepoint c02_identity');
    throw error;
  }
}
async function exercise(db, observer, sources, check) {
  const bodies = Object.entries(sources).map(([name,bytes]) => candidateBody(name,bytes));
  for (const body of bodies) await db.query(body);
  await check('DDL stays inside the uncommitted transaction', async () => assert.equal(await candidateAbsent(observer), true));
  await check('All 11 function bodies, owners and secure search paths match the exact candidate', async () => {
    const expected = new Map(bodies.flatMap(sql => [...sql.matchAll(/create function ([a-z_.]+)\([\s\S]*?\bas \$\$([\s\S]*?)\$\$;/g)]
      .map(match => [match[1],match[2]])));
    assert.equal(expected.size,11);
    const actual = (await db.query(`select n.nspname||'.'||p.proname name,p.prosrc body,p.proconfig config,
      pg_get_userbyid(p.proowner) owner,p.prosecdef definer from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='language_private' or (n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read'))`)).rows;
    assert.equal(actual.length,expected.size);
    for (const row of actual) {
      assert.equal(row.body,expected.get(row.name)); assert.equal(row.owner,'postgres');
      assert.ok(row.config.includes('search_path=pg_catalog'));
      assert.equal(row.definer,row.name==='language_private.require_admin'||row.name.startsWith('public.'));
    }
  });
  await check('Six private tables retain RLS and no client grants; only authenticated may execute the public RPCs', async () => {
    const tables = (await db.query("select oid,relname,relrowsecurity from pg_class where relnamespace='language_private'::regnamespace and relkind='r'")).rows;
    assert.equal(tables.length,6);assert.ok(tables.every(t=>t.relrowsecurity));
    for(const role of ['anon','authenticated','service_role']) {
      assert.equal((await db.query("select has_schema_privilege($1,'language_private','usage') or has_schema_privilege($1,'language_private','create') as allowed",[role])).rows[0].allowed,false);
      for(const table of tables) assert.equal((await db.query("select has_table_privilege($1,$2::oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as allowed",[role,table.oid])).rows[0].allowed,false);
      assert.equal((await db.query("select exists(select 1 from pg_proc where pronamespace='language_private'::regnamespace and has_function_privilege($1,oid,'execute')) as allowed",[role])).rows[0].allowed,false);
      for(const rpc of ['command','read']) assert.equal((await db.query('select has_function_privilege($1,$2,\'execute\') as allowed',[role,`public.admin_language_draft_${rpc}(jsonb)`])).rows[0].allowed,role==='authenticated');
    }
    const publicGrants=(await db.query(`select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace,
      lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      where (n.nspname='language_private' or (n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read'))) and a.grantee=0`)).rows[0].n;
    assert.equal(publicGrants,0);
  });
  const admins=(await db.query("select user_id from public.profiles where role='super_admin' and status='active' and deleted_at is null and not coalesce(is_synthetic_user,false)")).rows;
  assert.equal(admins.length,1);
  const claims={sub:admins[0].user_id,role:'authenticated',aal:'aal2'};
  const call=(rpc,payload,overrides={},role='authenticated')=>asRole(db,role,{...claims,...overrides},async()=>
    (await db.query(`select public.admin_language_draft_${rpc}($1::jsonb) value`,[JSON.stringify(payload)])).rows[0].value);
  const query={format:'kurdlove.language-draft-read.v1',operation:'list',locale:'ckb-IQ',state:'all',after:null,limit:2};
  const base={locale:'ckb-IQ',catalogHash:'a'.repeat(64),mappingHash:'b'.repeat(64)};
  const textId='runtime.'+'c'.repeat(64);
  const command={format:'kurdlove.language-draft.v1',requestId:crypto.randomUUID(),operation:'create',base,
    changes:[{id:textId,field:'comment',value:'Rollback-only staging proposal'}]};
  for(const role of ['anon','service_role']) await check(`${role} cannot invoke either RPC`,async()=>{
    for(const [rpc,payload] of [['read',query],['command',command]])await assert.rejects(()=>call(rpc,payload,{},role),{code:'42501'});
  });
  for(const [name,override,code] of [['no user',{sub:null},'PT401'],['AAL1',{aal:'aal1'},'PT403'],
    ['nonexistent user',{sub:crypto.randomUUID()},'PT403'],['wrong JWT role',{role:'service_role'},'PT403']]) {
    await check(`${name} denied before read/write processing`,async()=>{
      for(const [rpc,payload] of [['read',query],['command',command]])await assert.rejects(()=>call(rpc,payload,override),{code});
    });
  }
  const catalogId=crypto.randomUUID();
  await db.query('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
    [catalogId,base.locale,base.catalogHash,base.mappingHash,JSON.stringify({[textId]:{source:'Hello',translation:'Base',reviewReady:false}})]);
  await db.query('insert into language_private.registry(locale,catalog_id) values($1,$2)',[base.locale,catalogId]);
  await check('New private registry starts disabled and rejects writing',async()=>{
    assert.equal((await db.query('select draft_enabled from language_private.registry')).rows[0].draft_enabled,false);
    await assert.rejects(()=>call('command',command),{code:'PT409'});
  });
  await db.query('update language_private.registry set draft_enabled=true where locale=$1',[base.locale]);
  const auditBefore=(await db.query('select count(*)::int n from public.admin_actions')).rows[0].n;
  let saved;
  await check('Existing admin SQL fixture creates draft, audit and receipt together',async()=>{
    saved=await call('command',command);assert.equal(saved.result.revision,1);assert.equal(saved.head.state,'draft');
    assert.equal((await db.query('select count(*)::int n from public.admin_actions')).rows[0].n,auditBefore+1);
    assert.equal((await db.query('select admin_id=$1 as same_actor,action from public.admin_actions where id=$2',[claims.sub,saved.result.auditId])).rows[0].same_actor,true);
    await db.query('set constraints all immediate');
  });
  await check('Repeated request returns original receipt without a second audit',async()=>{
    const replay=await call('command',command);assert.equal(replay.replayed,true);assert.equal(replay.result.auditId,saved.result.auditId);
    assert.equal((await db.query('select count(*)::int n from public.admin_actions')).rows[0].n,auditBefore+1);
  });
  const draftId=()=>saved.result.draftId;
  const detail=revision=>({format:query.format,operation:'read',draftId:draftId(),revision,after:null,limit:2});
  await check('List and pinned detail expose the expected fixture only',async()=>{
    const listed=await call('read',query);assert.equal(listed.items.length,1);assert.equal(listed.items[0].draftId,draftId());
    const read=await call('read',detail(1));assert.equal(read.revision.revision,1);assert.equal(read.items.length,1);
    assert.equal(read.items[0].value,command.changes[0].value);
  });
  const edit={...command,requestId:crypto.randomUUID(),operation:'edit',draftId:draftId(),expectedRevision:1,
    changes:[{id:textId,field:'comment',value:'Second rollback-only proposal'}]};
  await check('Edit preserves pinned history and rejects stale revision',async()=>{
    const edited=await call('command',edit);assert.equal(edited.result.revision,2);
    assert.equal((await call('read',detail(1))).items[0].value,command.changes[0].value);
    await assert.rejects(()=>call('command',{...edit,requestId:crypto.randomUUID(),changes:[{id:textId,field:'comment',value:'Stale proposal'}]}),{code:'PT409'});
  });
  await check('Archive and history respect full-schema audit constraints',async()=>{
    const archived=await call('command',{format:command.format,operation:'archive',requestId:crypto.randomUUID(),draftId:draftId(),expectedRevision:2,reason:'Rollback-only rehearsal'});
    assert.equal(archived.result.revision,3);assert.equal(archived.head.state,'archived');
    const history=await call('read',{format:query.format,operation:'history',draftId:draftId(),before:null,limit:5});
    assert.deepEqual(history.items.map(x=>x.revision),[3,2,1]);
    assert.equal((await db.query('select count(*)::int n from public.admin_actions')).rows[0].n,auditBefore+3);
    await db.query('set constraints all immediate');
  });
  await check('All fixture DDL remains invisible to the separate observer',async()=>assert.equal(await candidateAbsent(observer),true));
}
async function main() {
  loadLocalTargetContext({allowedKeys:['SUPABASE_TARGET_PROJECT_REF','SUPABASE_TARGET_DB_HOST','SUPABASE_TARGET_DB_CA_FILE']});
  const env={...process.env,SUPABASE_TARGET_DB_CA_FILE:process.env.SUPABASE_TARGET_DB_CA_FILE||path.join(ROOT,'tmp/certificates/supabase-prod-ca-2021.crt')};
  const opt=validateRun(env,process.argv.slice(2));
  const sources=Object.fromEntries(Object.keys(APPROVED).map(name=>[name,file(PREFIX+name)]));
  for(const [name,bytes] of Object.entries(sources))candidateBody(name,bytes);
  const baseline=JSON.parse(file(BASELINE+'metadata.json')),manifest=JSON.parse(file(BASELINE+'manifest.json'));
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const password=new Entry('kurdlove-supabase',STAGING_REF).getPassword();assert.ok(password);
  const options={...opt.options,password,application_name:'kurdlove-c02-rollback-only'};
  const db=new Client(options),observer=new Client(options);
  db.on('error',()=>{});observer.on('error',()=>{});
  const report={task:'C02',projectRef:STAGING_REF,startedAt:new Date().toISOString(),mode:'rollback-only full staging schema rehearsal',
    sources:sourceManifest(),checks:[],rolledBack:false,observerVerified:false,activationApproved:false,realAuthMfaHttpAcceptance:false,
    limits:['Privileged SQL claims are simulated, not real Auth/MFA or HTTP acceptance.',
      'No new administrator, account or MFA changes. Only private fixture rows and rollback-only audit rows.',
      'Schema metadata fingerprints and eight protected table fingerprints are checked; unrelated user data is not rescanned.',
      'Not a persistent installation, Edge deploy, UI integration or publishing approval.']};
  const check=async(name,fn)=>{try{await fn();report.checks.push({name,status:'PASS'});}catch(error){report.checks.push({name,status:'FAIL',code:error.code||'ASSERTION'});throw error;}};
  let before,attempted=false;
  try {
    await db.connect();await observer.connect();
    const current=await prepare(observer,readMigrations(path.join(ROOT,'supabase/migrations')));
    await check('Fresh preflight and captured trigger/default dependencies match reviewed baseline',async()=>validateBaseline(current,baseline,manifest));
    report.preflight=current.manifest.checks;report.adminReadiness=current.metadata.adminReadiness;
    before=await readState(observer);report.before=before;
    attempted=true;
    await withRollback(db,()=>exercise(db,observer,sources,check));
    report.rolledBack=true;
  } catch(error) {report.error={code:error.code||'ASSERTION'};}
  finally {
    if(attempted&&!report.rolledBack)try{await db.query('rollback');report.rolledBack=true;}catch{report.rollbackError=true;}
    await db.end().catch(()=>{});
    if(before)try{
      report.after=await readState(observer);
      await check('Separate observer confirms no candidate schema or RPC survived',async()=>assert.equal(await candidateAbsent(observer),true));
      await check('Existing schema metadata and eight protected tables are unchanged',async()=>assert.deepEqual(report.after,before));
      report.observerVerified=true;
    }catch(error){report.cleanupError={code:error.code||'ASSERTION'};}
    await observer.end().catch(()=>{});
    report.finishedAt=new Date().toISOString();
    report.ok=!report.error&&!report.cleanupError&&report.rolledBack&&report.observerVerified&&report.checks.every(x=>x.status==='PASS');
    report.toolSources=[__filename,path.join(ROOT,STATE_SQL),path.join(ROOT,'scripts/admin-language-draft-package.cjs')]
      .map(name=>({file:path.relative(ROOT,name).replace(/\\/g,'/'),sha256:hash(fs.readFileSync(name))}));
    outputPath(['--out',opt.out]);fs.mkdirSync(path.dirname(opt.out),{recursive:true});
    fs.writeFileSync(opt.out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  }
  console.log(JSON.stringify({ok:report.ok,passed:report.checks.filter(x=>x.status==='PASS').length,failed:report.checks.filter(x=>x.status==='FAIL'),
    rolledBack:report.rolledBack,observerVerified:report.observerVerified,error:report.error,cleanupError:report.cleanupError,out:path.relative(ROOT,opt.out)}));
  if(!report.ok)process.exitCode=1;
}
module.exports={APPROVED,DATA_TABLES,candidateBody,validateRun,validateBaseline,dependencies,withRollback,exercise};
if(require.main===module)main().catch(()=>{console.error('C02 staging rehearsal refused or unavailable; no activation mode exists.');process.exitCode=2;});
