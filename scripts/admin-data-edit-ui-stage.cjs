const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const activation = require('./admin-data-edit-activate.cjs');
const pkg = require('./admin-data-edit-package.cjs');
const stage = require('./admin-data-edit-stage.cjs');
const { connection } = require('./integration-assurance-stage.cjs');
const { sequenceState, verifyPackage } = require('./admin-data-edit-stage-rehearsal.cjs');
const LOCAL = pkg.PACKAGE + '/ui-fixture-local.json';
const CATEGORY = 'c03-ui-20261022';
const SOURCE = 'admin';
const BODY = 'C03 UI acceptance 20261022 - private neutral fixture';
const EDITED = 'C03 UI acceptance 20261022 - saved through admin';
const at = () => new Date().toISOString();
const read = activation.read;
const save = activation.save;
const file = name => activation.OUT + '/' + name + '.json';
async function connect() {
  const db = connection(); await db.connect();
  await db.query("set statement_timeout='30s';set lock_timeout='3s'");
  await stage.identify(db); return db;
}
async function location(db, member) {
  const rows = (await db.query(`select jsonb_build_object('source',source,'updated_at',updated_at) restore,
    encode(sha256(convert_to((to_jsonb(l)-'source'-'updated_at')::text,'UTF8')),'hex') rest_sha256
    from public.user_locations l where user_id=$1`, [member])).rows;
  assert.equal(rows.length, 1, 'APPROVED_MEMBER_LOCATION_REQUIRED'); return rows[0];
}
async function prepare() {
  activation.exactPackage();
  assert.equal(read(file('frontend-delivery')).status, 'PASS');
  assert.equal(fs.existsSync(path.join(pkg.ROOT, LOCAL)), false);
  const db = await connect();
  try {
    await db.query('begin isolation level repeatable read read write');
    const before = await stage.fingerprint(db), sequences = await sequenceState(db);
    assert.equal(before.admins.count, 1);
    await verifyPackage(db);
    const admin = (await db.query("select user_id from public.profiles where role='super_admin' and status='active' and deleted_at is null")).rows;
    assert.equal(admin.length, 1);
    const members = (await db.query(`select p.user_id from auth.users u join public.profiles p on p.user_id=u.id
      where lower(u.email)=$1 and p.role='member' and public.is_real_active_profile(p.user_id)`, ['lalo.peshawa@gmail.com'])).rows;
    assert.equal(members.length, 1); const member = members[0].user_id;
    const loc = await location(db, member);
    assert.notEqual(loc.restore.source, SOURCE);
    assert.equal((await db.query('select count(*)::int n from public.event_categories where slug=$1', [CATEGORY])).rows[0].n, 0);
    assert.equal(before.data['c03_data_edits.receipts'].count, 0);
    const actual = await stage.schema(db);
    const prior = read(stage.base + '/preflight-verified.json').actual;
    const triggers = actual.triggers.filter(row => ['posts','event_categories','user_locations'].includes(row.table_name))
      .map(({body,function_definition,...row}) => ({...row,bodySha256:pkg.hash(body),definitionSha256:pkg.hash(function_definition)}));
    assert.deepEqual(triggers, prior.triggers.filter(row => ['posts','event_categories','user_locations'].includes(row.table_name)));
    const post = randomUUID();
    const local = { member, actor: admin[0].user_id, post, location: loc };
    fs.writeFileSync(path.join(pkg.ROOT, LOCAL), JSON.stringify(local), { flag:'wx' });
    save('ui-fixture-attempt', {taskId:'C03',at:at(),status:'STARTED',before,sequences,post,
      member,actor:admin[0].user_id,categorySlug:CATEGORY,originalLocationRestSha256:loc.rest_sha256,
      localRestoreData:LOCAL,reviewedTriggers:triggers});
    await db.query("select set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claims','{\"role\":\"service_role\"}',true)");
    await db.query("insert into public.posts(id,author_id,body,visibility) values($1,$2,$3,'private')", [post,member,BODY]);
    const after = await stage.fingerprint(db);
    for(const [table,value] of Object.entries(before.data)) if(table!=='public.posts') assert.deepEqual(after.data[table],value,'FIXTURE_SIDE_EFFECT:'+table);
    assert.deepEqual(after.schema,before.schema); assert.deepEqual(await sequenceState(db),sequences);
    await db.query('commit');
    save('ui-fixture-ready', {taskId:'C03',at:at(),status:'PASS',post,member,categorySlug:CATEGORY,
      postVisibility:'private',postBody:BODY,editedBody:EDITED,locationSource:SOURCE,
      accountOrPermissionChanged:false,uiWritesNotYetRun:true});
    console.log('Private neutral fixture ready. Category slug: '+CATEGORY+'; post: '+post);
  } catch(error) { await db.query('rollback').catch(()=>{}); throw error; }
  finally { await db.end(); }
}
async function check(db) {
  const fixture = read(LOCAL), baseline = read(file('ui-fixture-attempt'));
  const receipts = (await db.query(`select actor_id,request_id,operation,receipt,
    octet_length(request_hash) hash_bytes from c03_data_edits.receipts order by operation`)).rows;
  assert.equal(receipts.length,3,'EXPECTED_THREE_HOSTED_UI_RECEIPTS');
  assert.deepEqual(receipts.map(row=>row.operation),['content','master','profile']);
  const category = (await db.query('select id,label,active from public.event_categories where slug=$1',[CATEGORY])).rows;
  assert.equal(category.length,1); assert.equal(category[0].active,false);
  assert.equal(category[0].label,'C03 UI acceptance 20261022');
  assert.deepEqual((await db.query('select author_id,body,visibility,status::text,deleted_at from public.posts where id=$1',[fixture.post])).rows,
    [{author_id:fixture.member,body:EDITED,visibility:'private',status:'approved',deleted_at:null}]);
  const loc = await location(db,fixture.member);
  assert.equal(loc.restore.source,SOURCE); assert.equal(loc.rest_sha256,fixture.location.rest_sha256,'LOCATION_OTHER_FIELDS_CHANGED');
  const cases = [];
  for(const row of receipts) {
    assert.equal(row.actor_id,fixture.actor); assert.equal(row.hash_bytes,32);
    assert.equal(row.receipt.requestId,row.request_id); assert.equal(row.receipt.outcome,'applied');
    const expected = row.operation==='master'
      ? {action:'admin_create_master_data',type:'event_category',target:category[0].id,table:'event_categories'}
      : row.operation==='profile'
        ? {action:'admin_update_profile_data',type:'user_location',target:fixture.member,table:'user_locations'}
        : {action:'admin_update_content_data',type:'post',target:fixture.post,table:'posts'};
    const audits = (await db.query(`select admin_id,action,target_type,target_id,metadata from public.admin_actions where metadata->>'requestId'=$1`,[row.request_id])).rows;
    assert.equal(audits.length,1); const audit = audits[0];
    assert.equal(audit.admin_id,fixture.actor); assert.equal(audit.action,expected.action);
    assert.equal(audit.target_type,expected.type); assert.equal(audit.target_id,expected.target);
    assert.equal(audit.metadata.table,expected.table);
    assert.deepEqual(Object.keys(audit.metadata).sort(),row.operation==='profile'?['fields','requestId','section','table']:['fields','requestId','table']);
    cases.push({operation:row.operation,requestId:row.request_id,targetId:expected.target,
      actorBound:true,auditRows:1,outcome:row.receipt.outcome,fields:audit.metadata.fields,fieldValuesAbsentFromAudit:true});
  }
  const after = await stage.fingerprint(db);
  const allowed = ['public.posts','public.event_categories','public.user_locations','public.admin_actions','c03_data_edits.receipts'];
  for(const [table,value] of Object.entries(baseline.before.data)) if(!allowed.includes(table)) assert.deepEqual(after.data[table],value,'UNEXPECTED_UI_SIDE_EFFECT:'+table);
  assert.deepEqual(after.schema,baseline.before.schema); assert.deepEqual(after.admins,baseline.before.admins);
  assert.equal(after.data['public.admin_actions'].count,baseline.before.data['public.admin_actions'].count+3);
  assert.deepEqual(await sequenceState(db),baseline.sequences);
  return {taskId:'C03',at:at(),status:'PASS',cases,categoryId:category[0].id,after,
    ordinaryUiAuthenticated:true,protectedTablesChecked:Object.keys(baseline.before.data).length-allowed.length,
    memberIdentityAndAdminPreserved:true,liveRoleTransitionCovered:false};
}
async function verifyUi() {
  const db = await connect();
  try { await db.query('begin isolation level repeatable read read only'); save('ui-verified',await check(db)); console.log('Three hosted UI edits, actor-bound audit and matching receipts independently verified.'); }
  finally {await db.query('rollback').catch(()=>{});await db.end();}
}
async function cleanup() {
  const verified = read(file('ui-verified')), fixture = read(LOCAL), baseline=read(file('ui-fixture-attempt'));
  assert.equal(verified.status,'PASS');
  const db = await connect();
  try {
    await db.query('begin isolation level repeatable read read write');
    await check(db);
    const restored = await db.query(`update public.user_locations set source=$2,
      updated_at=($3::jsonb->>'updated_at')::timestamptz where user_id=$1 and source=$4`,
      [fixture.member,fixture.location.restore.source,JSON.stringify(fixture.location.restore),SOURCE]);
    assert.equal(restored.rowCount,1);
    assert.equal((await db.query("delete from public.posts where id=$1 and author_id=$2 and body=$3 and visibility='private'",[fixture.post,fixture.member,EDITED])).rowCount,1);
    assert.equal((await db.query('delete from public.event_categories where id=$1 and slug=$2 and active=false',[verified.categoryId,CATEGORY])).rowCount,1);
    const after = await stage.fingerprint(db);
    for(const [table,value] of Object.entries(baseline.before.data)) if(!['public.admin_actions','c03_data_edits.receipts'].includes(table)) assert.deepEqual(after.data[table],value,'CLEANUP_NOT_EXACT:'+table);
    assert.deepEqual(after.data['public.admin_actions'],verified.after.data['public.admin_actions']);
    assert.deepEqual(after.data['c03_data_edits.receipts'],verified.after.data['c03_data_edits.receipts']);
    assert.deepEqual(after.schema,baseline.before.schema); assert.deepEqual(await sequenceState(db),baseline.sequences);
    await db.query('commit');
    save('ui-cleanup-committed',{taskId:'C03',at:at(),status:'PASS',after,auditAndReceiptsRetained:true});
  }catch(error){await db.query('rollback').catch(()=>{});throw error;}
  finally{await db.end();}
  const independent=await connect();
  try{
    await independent.query('begin isolation level repeatable read read only');
    const after=await stage.fingerprint(independent);
    assert.deepEqual(after,read(file('ui-cleanup-committed')).after);
    assert.deepEqual(await sequenceState(independent),baseline.sequences);
    save('ui-cleanup-verified',{taskId:'C03',at:at(),status:'PASS',independentConnection:true,
      originalProfileDataExactlyRestored:true,privatePostRemoved:true,inactiveCategoryRemoved:true,
      retainedAuditRows:3,retainedReceipts:3,soleAdminPreserved:true,productionChanged:false});
    fs.unlinkSync(path.join(pkg.ROOT,LOCAL));
    console.log('Fixtures removed and original member data restored exactly; three audit rows and receipts retained.');
  }finally{await independent.query('rollback').catch(()=>{});await independent.end();}
}
async function main(){const modes={prepare,verify:verifyUi,cleanup};assert.ok(Object.hasOwn(modes,process.argv[2]));await modes[process.argv[2]]();}
if(require.main===module)main().catch(error=>{console.error(error instanceof assert.AssertionError?error.message.split('\n')[0]:'C03_UI_'+(error.code||'FAILED'));process.exitCode=1;});
