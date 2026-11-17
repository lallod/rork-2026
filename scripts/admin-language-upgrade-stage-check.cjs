const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { buildBundle, isolatedDatabase, ROOT, BASELINE, INSTALLED_GUARD, FIXTURE_SQL, TARGET } = require('./admin-language-delivery-bundle.cjs');
const { PGlite } = require('@electric-sql/pglite');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { packageConnectionOptions } = require('./supabase-stage-chat-package.cjs');
const stage = require('./admin-language-upgrade-stage.cjs');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const read = file => fs.readFileSync(path.join(ROOT,file),'utf8');
async function seed(db) {
  for (const table of stage.PROTECTED_TABLES.filter(t => !['public.profiles','public.admin_actions','supabase_migrations.schema_migrations'].includes(t))) {
    await db.query(`create table ${table}(id text primary key,value text);insert into ${table} values('old','keep');`);
  }
  await db.query(`create schema supabase_migrations;
    create table supabase_migrations.schema_migrations(version text primary key,name text,statements text[]);
    insert into public.profiles values('${id(1)}','super_admin','active',null,false);
    insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries)
      values('${id(2)}','ckb-IQ','${'a'.repeat(64)}','${'b'.repeat(64)}','{}');
    insert into language_private.registry values('ckb-IQ','${id(2)}',false);
    begin;
    insert into language_private.drafts(id,catalog_id,created_by,revision) values('${id(3)}','${id(2)}','${id(1)}',2);
    insert into language_private.revisions(draft_id,revision,state,cells,snapshot_hash,actor_id) values
      ('${id(3)}',1,'draft','{"test:comment":"keep"}','${'c'.repeat(64)}','${id(1)}'),
      ('${id(3)}',2,'archived','{"test:comment":"keep"}','${'c'.repeat(64)}','${id(1)}');
    insert into public.admin_actions(admin_id,action) values('${id(1)}','language_draft.archive');commit;`);
  for (const [version,file] of [['202610050001',BASELINE],['202610050002',INSTALLED_GUARD]])
    await db.query('insert into supabase_migrations.schema_migrations values($1,$2,$3)',[version,'previous',[read(file)]]);
}
async function localDb(nonSuperuser = false) {
  const engine = nonSuperuser ? new PGlite() : await isolatedDatabase(true,true);
  if (nonSuperuser) {
    await engine.exec(`create role fixture_session superuser; set session authorization fixture_session;
      alter role postgres rename to fixture_bootstrap; create role postgres login createrole;
      alter database postgres owner to postgres; grant all on schema public to postgres;
      set session authorization postgres; set search_path=pg_catalog,public;`);
    await engine.exec(FIXTURE_SQL);
    await engine.query("select set_config('kurdlove.c02.target_ref',$1,false)", [TARGET]);
    await engine.exec(read(BASELINE)); await engine.exec(read(INSTALLED_GUARD));
  }
  const db = { engine, query: async (sql, values) => {
    if (values || /^\s*(select|with)\b/i.test(sql)) return engine.query(sql,values);
    const results = await engine.exec(sql);
    return { ...(results.at(-1) || { rows: [] }), command: /^\s*(commit|rollback)\s*$/i.exec(sql)?.[1].toUpperCase() };
  } };
  await seed(db); return db;
}
const approvalFor = (candidate,before) => ({ ...stage.approvalTemplate(candidate,before), approved: true,
  approvedAt: new Date().toISOString(), ownerConfirmation: 'LOCAL ISOLATED FIXTURE ONLY; NOT OWNER APPROVAL', dependencyReview: true });
async function main() {
  const out = outputPath(process.argv.slice(2)), checks = [];
  const candidate = await stage.candidateFromBundle(await buildBundle()), db = await localDb();
  const check = async (name,run) => {
    try { await run(); checks.push({name,passed:true}); console.log('PASS '+name); }
    catch (error) { checks.push({name,passed:false,message:error.message,code:error.code}); throw error; }
  };
  let failure;
  try {
    const before = await stage.readOnlyState(db), approval = approvalFor(candidate,before);
    const options = { candidate,before,approval,persist: async () => {} }; let savedEvidence;
    const unchanged = async () => stage.same(await stage.readOnlyState(db),before);
    await check('Exact installed baseline, two prior migrations and disabled new-package template', async () => {
      stage.validateBefore(before,candidate); stage.validateApproval(approval,candidate,before);
      const template = stage.approvalTemplate(candidate,before);
      assert.equal(template.approved,false); assert.equal(template.dependencyReview,false);
      assert.throws(() => stage.validateApproval(template,candidate,before));
    });
    await check('Only the pinned staging project and verified TLS connection options are accepted',async()=>{
      const env={SUPABASE_TARGET_PROJECT_REF:candidate.identity.projectRef,SUPABASE_TARGET_DB_HOST:candidate.identity.host,
        SUPABASE_TARGET_DB_CA_FILE:path.join(ROOT,'tmp/certificates/supabase-prod-ca-2021.crt')};
      const config=packageConnectionOptions(env);assert.equal(config.ssl.rejectUnauthorized,true);
      assert.equal(config.user,'postgres.'+candidate.identity.projectRef);assert.equal(config.options,'-c default_transaction_read_only=on');
      for(const change of [{SUPABASE_TARGET_PROJECT_REF:'another-project'},{SUPABASE_TARGET_DB_HOST:'example.com'},
        {SUPABASE_TARGET_DB_CA_FILE:''}])assert.throws(()=>packageConnectionOptions({...env,...change}));
    });
    await check('Apply requires a separately promoted exact migration; prepare does not create one',async()=>{
      stage.registeredMigration(candidate,false);
      if (fs.existsSync(path.join(ROOT,stage.MIGRATION))) {
        stage.registeredMigration(candidate,true);
        assert.throws(()=>stage.registeredMigration({...candidate,sql:candidate.sql+'\n'},true));
      } else assert.throws(()=>stage.registeredMigration(candidate,true));
    });
    await check('Missing, stale, future, unreviewed, altered or extra approvals are rejected', async () => {
      assert.throws(() => stage.validateApproval(null,candidate,before));
      for (const change of [a=>{a.approved=false;},a=>{a.dependencyReview=false;},a=>{a.mode='activate';},
        a=>{a.identity.projectRef='production';},a=>{a.identity.executorSha256='wrong';},a=>{a.baselineSha256='wrong';},
        a=>{a.ownerConfirmation='';},a=>{a.approvedAt='invalid';},a=>{a.extra=true;},
        a=>{a.approvedAt=new Date(Date.now()-86401000).toISOString();},a=>{a.approvedAt=new Date(Date.now()+60000).toISOString();}]) {
        const altered=structuredClone(approval);change(altered);assert.throws(()=>stage.validateApproval(altered,candidate,before));
      }
    });
    await check('Unapproved execution cannot issue its first database query', async () => {
      let queries=0;
      await assert.rejects(()=>stage.applyAtomic({query(){queries++;}}, {...options,approval:stage.approvalTemplate(candidate,before)}));
      assert.equal(queries,0);
    });
    await check('Altered executable SQL cannot issue its first database query', async () => {
      let queries=0;
      await assert.rejects(()=>stage.applyAtomic({query(){queries++;}}, {...options,candidate:{...candidate,sql:candidate.sql+'\n'}}));
      assert.equal(queries,0);
    });
    for (const [name,match] of [['locks',s=>s.startsWith('lock table ')],['upgrade SQL',s=>s===candidate.sql],
      ['ledger write',s=>s.startsWith('insert into supabase_migrations')]]) {
      await check(`Failure after ${name} rolls back schema, data and ledger together`,async()=>{
        let injected=false;
        const fault={query:async(s,v)=>{const result=await db.query(s,v);if(!injected&&match(s)){injected=true;throw Error('injected');}return result;}};
        await assert.rejects(()=>stage.applyAtomic(fault,options),{code:'UPGRADE_ROLLED_BACK'});
        assert.equal(injected,true);await unchanged();
      });
    }
    await check('A changed approved data snapshot stops before upgrade SQL',async()=>{
      let executed=false, injected=false;
      const fault={query:async(s,v)=>{if(s===candidate.sql)executed=true;
        if(!injected&&s.startsWith('lock table ')){injected=true;await db.query("update public.profile_options set value='drift'");}return db.query(s,v);}};
      await assert.rejects(()=>stage.applyAtomic(fault,options),{code:'UPGRADE_ROLLED_BACK'});
      assert.equal(executed,false);await unchanged();
    });
    for(const [name,sql] of [
      ['unrelated schema',"alter table public.profile_options add column unexpected text"],
      ['new client grant',"grant usage on schema language_release_private to authenticated"],
      ['new helper configuration',"alter function language_delivery_private.read_release(text) set statement_timeout='30s'"],
    ])await check(`Post-upgrade ${name} drift prevents COMMIT`,async()=>{
      const fault={query:async(s,v)=>{const result=await db.query(s,v);if(s===candidate.sql)await db.query(sql);return result;}};
      await assert.rejects(()=>stage.applyAtomic(fault,options),{code:'UPGRADE_ROLLED_BACK'});await unchanged();
    });
    await check('Precommit evidence failure prevents installation',async()=>{
      let reached=false;
      await assert.rejects(()=>stage.applyAtomic(db,{...options,persist:async r=>{assert.equal(r.status,'VALIDATED_NOT_YET_COMMITTED');reached=true;throw Error('disk');}}),{code:'UPGRADE_ROLLED_BACK'});
      assert.equal(reached,true);await unchanged();
    });
    await check('Missing COMMIT acknowledgement is independently classified as not installed',async()=>{
      let error,commits=0;
      const fault={query:(s,v)=>{if(s==='commit'){commits++;throw Error('connection');}return db.query(s,v);}};
      try{await stage.applyAtomic(fault,options);}catch(caught){error=caught;}
      assert.equal(commits,1);assert.equal(error.code,'COMMIT_ACKNOWLEDGEMENT_UNCERTAIN');
      assert.equal(stage.classify(before,error.expectedAfter,await stage.readOnlyState(db)),'NOT_INSTALLED_VERIFIED');await unchanged();
    });
    await check('A ROLLBACK acknowledgement is not a successful COMMIT',async()=>{
      const fault={query:(s,v)=>db.query(s==='commit'?'rollback':s,v)};
      await assert.rejects(()=>stage.applyAtomic(fault,options),{code:'COMMIT_ACKNOWLEDGEMENT_UNCERTAIN'});await unchanged();
    });
    await check('Successful COMMIT with a lost reply is reconciled, never automatically repeated',async()=>{
      let error,commits=0,saved;
      const fault={query:async(s,v)=>{const result=await db.query(s,v);if(s==='commit'){commits++;throw Error('lost reply');}return result;}};
      try{await stage.applyAtomic(fault,{...options,persist:r=>{saved=r;savedEvidence=r;}});}catch(caught){error=caught;}
      assert.equal(commits,1);assert.equal(error.code,'COMMIT_ACKNOWLEDGEMENT_UNCERTAIN');
      const observed=await stage.readOnlyState(db);
      assert.equal(stage.classify(before,error.expectedAfter,observed),'INSTALLED_DISABLED_VERIFIED');
      stage.validateAfter(before,observed,candidate);assert.equal(saved.identity.sqlSha256,candidate.identity.sqlSha256);
    });
    await check('A retry cannot overwrite the installed schema or ledger',async()=>{
      const committed=await stage.readOnlyState(db);
      await assert.rejects(()=>stage.applyAtomic(db,options),{code:'UPGRADE_ROLLED_BACK'});
      stage.same(await stage.readOnlyState(db),committed);
    });
    await check('Recovery observation uses a read-only transaction and never issues upgrade SQL',async()=>{
      const queries=[];
      const observer={query:(s,v)=>{queries.push(s);return db.query(s,v);}};
      const result=await stage.reconcile(observer,candidate,savedEvidence);
      assert.equal(result.status,'INSTALLED_DISABLED_VERIFIED');assert.equal(result.automaticRetry,false);
      assert.equal(queries[0],'begin isolation level repeatable read read only');
      assert.equal(queries.at(-1),'rollback');assert.ok(!queries.includes(candidate.sql));
      let calls=0;
      await assert.rejects(()=>stage.reconcile({query:()=>{calls++;}},candidate,{...savedEvidence,identity:{}}));
      assert.equal(calls,0);
    });
    await check('Partial observations, grant drift and changed ledger require reconciliation',async()=>{
      const after=await stage.readOnlyState(db);
      for(const change of [s=>{s.ledger[0].statements[0]+=' ';},s=>{s.release.roles[0].login=true;},
        s=>{s.reviewEvidenceRows=1;},s=>{delete s.data;},s=>{s.closed.rpcs=false;}]){
        const observed=structuredClone(after);change(observed);
        assert.equal(stage.classify(before,after,observed),'RECONCILIATION_REQUIRED');
        assert.throws(()=>stage.validateAfter(before,observed,candidate));
      }
    });
    const managed = await localDb(true);
    try {
      const managedBefore = await stage.readOnlyState(managed);
      const managedOptions = { candidate, before: managedBefore, approval: approvalFor(candidate,managedBefore), persist:async()=>{} };
      await check('Non-superuser role creator reproduces the two bootstrap ADMIN-only memberships',async()=>{
        assert.equal(managedBefore.executor.superuser,false);
        assert.equal(managedBefore.executor.bootstrapRole,'fixture_bootstrap');
        let observed, caught;
        try { await stage.applyAtomic(managed,{...managedOptions,persist:async record=>{
          observed=record.after;throw Error('intentional rollback');
        }}); } catch (error) { caught=error; }
        assert.equal(caught?.code,'UPGRADE_ROLLED_BACK');
        assert.equal(caught?.cause?.message,'intentional rollback');
        assert.equal(observed.release.memberships.length,2);
        assert.ok(observed.release.memberships.every(row=>row.member==='postgres'&&row.grantorOid===10&&row.admin&&!row.inherit&&!row.set));
        stage.same(await stage.readOnlyState(managed),managedBefore);
      });
      for(const [name,sql] of [
        ['client membership','grant language_release_executor to authenticated with inherit true'],
        ['creator SET privilege','grant language_release_executor to postgres with set true'],
        ['service-role administration','grant language_release_executor to service_role with admin true'],
        ['cross-service membership','grant language_delivery_reader to language_release_executor'],
      ])await check(`Managed creator ${name} drift is rejected and rolled back`,async()=>{
        let injected=false,caught;
        const fault={query:async(s,v)=>{const result=await managed.query(s,v);if(s===candidate.sql){await managed.query(sql);injected=true;}return result;}};
        try{await stage.applyAtomic(fault,managedOptions);}catch(error){caught=error;}
        assert.equal(injected,true);assert.equal(caught?.code,'UPGRADE_ROLLED_BACK');assert.equal(caught?.cause?.code,'ERR_ASSERTION');
        stage.same(await stage.readOnlyState(managed),managedBefore);
      });
      await check('Managed creator successful install preserves data and existing memberships exactly',async()=>{
        const result=await stage.applyAtomic(managed,managedOptions);
        assert.equal(result.commitAcknowledged,true);
        const after=await stage.readOnlyState(managed);stage.validateAfter(managedBefore,after,candidate);
        for(const mutate of [s=>{s.release.memberships.pop();},s=>{s.release.memberships[0].grantorOid=11;},
          s=>{s.release.memberships[0].inherit=true;},s=>{s.release.memberships[0].set=true;},s=>{s.release.memberships[0].admin=false;}]){
          const changed=structuredClone(after);mutate(changed);assert.throws(()=>stage.validateAfter(managedBefore,changed,candidate));
        }
      });
    }finally{await managed.engine.close();}
  } catch(error){failure={message:error.message,code:error.code};}
  finally{await db.engine.close();}
  outputPath(['--out',out]);fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({ok:!failure,task:'C02',checks,failure,identity:candidate.identity,
    liveDatabase:false,installation:false,activation:false,limits:['PGlite transaction command tags are adapted; independent native sessions and hosted acceptance are separate.']},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({ok:!failure,checks:checks.length,failure}));if(failure)process.exitCode=1;
}
module.exports={seed,localDb,approvalFor};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
