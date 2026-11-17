const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {Client}=require('pg');
const {options}=require('./admin-language-draft-concurrency-check.cjs');
const {ROOT,BASELINE,INSTALLED_GUARD,FIXTURE_SQL,buildBundle}=require('./admin-language-delivery-bundle.cjs');
const {seed,approvalFor}=require('./admin-language-upgrade-stage-check.cjs');
const stage=require('./admin-language-upgrade-stage.cjs');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function main(){
  const opt=options(process.argv.slice(2)),candidate=await stage.candidateFromBundle(await buildBundle());
  const clients=[],checks=[],races=[];let failure;
  async function connect(){
    const db=new Client({host:'127.0.0.1',port:opt.port,database:'postgres',user:'postgres',password:opt.password,
      ssl:false,connectionTimeoutMillis:5000,query_timeout:35000,application_name:'c02-upgrade-executor-'+opt.run});
    db.on('error',()=>{});await db.connect();clients.push(db);await db.query('set search_path=pg_catalog,public');return db;
  }
  const check=async(name,run)=>{try{await run();checks.push({name,passed:true});console.log('PASS '+name);}
    catch(error){checks.push({name,passed:false,message:error.message,code:error.code});throw error;}};
  let observer,a,b,server;
  try{
    observer=await connect();a=await connect();b=await connect();
    await check('Disposable PostgreSQL 17 loopback identity and distinct sessions',async()=>{
      const row=(await observer.query(`select current_setting('data_directory') data,current_setting('cluster_name') cluster,
        current_setting('listen_addresses') listen,current_setting('server_version') version,host(inet_server_addr()) host,
        current_setting('port')::int port,current_database() db,current_user actor`)).rows[0];
      assert.equal(path.resolve(row.data),opt.data);assert.equal(row.cluster,'c02_'+opt.run);
      assert.equal(row.listen,'127.0.0.1');assert.equal(row.host,'127.0.0.1');assert.equal(row.port,opt.port);
      assert.equal(row.db,'postgres');assert.equal(row.actor,'postgres');assert.match(row.version,/^17\./);
      assert.equal(new Set(clients.map(c=>c.processID)).size,3);
      assert.equal((await observer.query("select count(*)::int n from pg_tables where schemaname in ('public','auth','language_private')")).rows[0].n,0);
      server={version:row.version,runId:opt.run,port:row.port};
    });
    await observer.query(FIXTURE_SQL);
    await observer.query("select set_config('kurdlove.c02.target_ref',$1,false)",[candidate.identity.projectRef]);
    await observer.query(fs.readFileSync(path.join(ROOT,BASELINE),'utf8'));
    await observer.query(fs.readFileSync(path.join(ROOT,INSTALLED_GUARD),'utf8'));
    await seed(observer);
    const before=await stage.readOnlyState(observer),approval=approvalFor(candidate,before);
    const config={candidate,before,approval,persist:async()=>{}};
    await check('Native installed state matches the exact disabled upgrade baseline',async()=>stage.validateBefore(before,candidate));
    await check('Independent observation confirms rollback when precommit receipt cannot be saved',async()=>{
      let reached=false;
      await assert.rejects(()=>stage.applyAtomic(a,{...config,persist:()=>{reached=true;throw Error('disk');}}),{code:'UPGRADE_ROLLED_BACK'});
      assert.equal(reached,true);stage.same(await stage.readOnlyState(observer),before);
    });
    await check('Protected-table contention times out without partial installation',async()=>{
      await b.query('begin');await b.query('lock table public.profile_options in row exclusive mode');
      let settled=false;
      const pending=stage.applyAtomic(a,config).then(value=>({value}),error=>({error})).finally(()=>{settled=true;});
      try{
        let blockers=[];
        for(let n=0;n<600;n++){
          blockers=(await observer.query('select pg_blocking_pids($1) ids',[a.processID])).rows[0].ids;
          if(blockers.includes(b.processID)||settled)break;await pause(25);
        }
        assert.ok(blockers.includes(b.processID));races.push({name:'protected-table-lock',observed:true});
        const result=await pending;assert.equal(result.error?.code,'UPGRADE_ROLLED_BACK');assert.equal(result.error?.cause?.code,'55P03');
      }finally{await b.query('rollback');await pending;}
      stage.same(await stage.readOnlyState(observer),before);
    });
    await check('Lost reply after native COMMIT is independently recognized with exact ledger and closed access',async()=>{
      let saved,error,commits=0;
      const fault={query:async(s,v)=>{const result=await a.query(s,v);if(s==='commit'){commits++;throw Error('lost response');}return result;}};
      try{await stage.applyAtomic(fault,{...config,persist:r=>{saved=r;}});}catch(caught){error=caught;}
      assert.equal(error?.code,'COMMIT_ACKNOWLEDGEMENT_UNCERTAIN');assert.equal(commits,1);
      const observed=await stage.readOnlyState(observer);
      assert.equal(stage.classify(before,error.expectedAfter,observed),'INSTALLED_DISABLED_VERIFIED');
      stage.validateAfter(before,observed,candidate);assert.equal(saved.status,'VALIDATED_NOT_YET_COMMITTED');
    });
    await check('Re-execution cannot replace committed native upgrade or archived history',async()=>{
      const after=await stage.readOnlyState(observer);
      await assert.rejects(()=>stage.applyAtomic(b,config),{code:'UPGRADE_ROLLED_BACK'});
      stage.same(await stage.readOnlyState(observer),after);
    });
  }catch(error){failure={message:error.message,code:error.code,cause:error.cause?.message};}
  finally{for(const db of clients){try{await db.query('rollback');}catch{}}for(const db of clients)await db.end().catch(()=>{});}
  fs.mkdirSync(path.dirname(opt.out),{recursive:true});
  fs.writeFileSync(opt.out,JSON.stringify({ok:!failure,task:'C02',checks,races,failure,server,identity:candidate.identity,
    liveDatabase:false,installation:false,activation:false,scope:'Disposable loopback database; existing-admin claims are simulated.'},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({ok:!failure,checks:checks.length,failure}));if(failure)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
