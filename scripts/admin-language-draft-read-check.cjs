const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const { block } = require('./admin-language-draft-concurrency-check.cjs');
const root = 'supabase/candidates/c02-language-drafts/';
const contractFile = 'packages/shared/src/languageDraftContract.ts';
const readContractFile = 'packages/shared/src/languageDraftReadContract.ts';
const results = [];
function load(file, imports = {}, globals = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(file,'utf8'), { fileName:file,
    compilerOptions:{ target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS } });
  const value = { exports:{} };
  new Function('module','exports','require',...Object.keys(globals),compiled.outputText)(value,value.exports,
    key => { assert.ok(Object.hasOwn(imports,key),`Unexpected import ${key}`); return imports[key]; },...Object.values(globals));
  return value.exports;
}
const contract = load(contractFile);
const reads = load(readContractFile, { './languageDraftContract.ts':contract });
const writer = load(root+'gateway.ts', { '../../../packages/shared/src/languageDraftContract.ts':contract });
const readImports = { '../../../packages/shared/src/languageDraftReadContract.ts':reads,
  '../../../packages/shared/src/languageDraftContract.ts':contract, './gateway.ts':writer };
const gateway = load(root+'readGateway.ts',readImports);
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const textId = n => `runtime.${String(n).padStart(64,'0')}`;
const base = { locale:'ckb-IQ',catalogHash:'a'.repeat(64),mappingHash:'b'.repeat(64) };
const baseEn = { locale:'en-US',catalogHash:'c'.repeat(64),mappingHash:'d'.repeat(64) };
const list = (patch={}) => ({ format:reads.LANGUAGE_DRAFT_READ_FORMAT,operation:'list',locale:'ckb-IQ',state:'all',after:null,limit:2,...patch });
const read = (draftId,patch={}) => ({ format:reads.LANGUAGE_DRAFT_READ_FORMAT,operation:'read',draftId,revision:null,after:null,limit:2,...patch });
const history = (draftId,patch={}) => ({ format:reads.LANGUAGE_DRAFT_READ_FORMAT,operation:'history',draftId,before:null,limit:2,...patch });
const request = (body, init={}) => new Request('https://fixture.invalid/drafts/read', {
  method:'POST',headers:{'Content-Type':'application/json'},body:typeof body==='string' || body instanceof ReadableStream || body instanceof Uint8Array ? body : JSON.stringify(body),...init });
async function check(name,fn) {
  try { await fn(); results.push({name,status:'PASS'}); }
  catch(error) { results.push({name,status:'FAIL',code:error.code,detail:error.message}); throw error; }
}

async function main() {
  await check('Read contract and both gateways pass strict TypeScript', () => {
    const program = ts.createProgram([root+'readGateway.ts'], { target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,
      moduleResolution:ts.ModuleResolutionKind.Bundler,allowImportingTsExtensions:true,strict:true,noEmit:true,skipLibCheck:true });
    assert.deepEqual(ts.getPreEmitDiagnostics(program).filter(x=>x.category===ts.DiagnosticCategory.Error)
      .map(x=>ts.flattenDiagnosticMessageText(x.messageText,'\n')),[]);
  });
  await check('Canonical list, pinned read and history requests decode without extra fields', () => {
    for (const value of [list(),read(id(2)),read(id(2),{revision:2,after:textId(1)+':comment'}),history(id(2),{before:3})])
      assert.deepEqual(reads.decodeLanguageDraftQuery(JSON.stringify(value)),value);
  });
  await check('Malformed, forged, excessive and unpinned continuation queries are rejected', () => {
    for (const value of [null,[],{},list({actorId:id(1)}),list({limit:0}),list({limit:51}),list({limit:1.5}),list({limit:'2'}),
      list({locale:'ckb-iq'}),list({state:'published'}),list({after:id(3)+'\n'}),list({after:0}),read(id(2),{after:textId(1)+':comment'}),
      read(id(2),{revision:0}),read(id(2),{revision:Number.MAX_SAFE_INTEGER}),read(id(2),{revision:1,after:'bad'}),
      read(id(2),{revision:1,after:textId(1)+':comment\n'}),history(id(2),{before:0}),history(id(2),{before:'3'})]) {
      assert.throws(()=>reads.decodeLanguageDraftQuery(JSON.stringify(value)),{code:'INVALID_REQUEST'});
    }
    assert.throws(()=>reads.decodeLanguageDraftQuery('{bad'),{code:'INVALID_REQUEST'});
    assert.throws(()=>reads.decodeLanguageDraftQuery(' '.repeat(8193)),{code:'REQUEST_TOO_LARGE'});
  });
  const db = new PGlite(); let sequence=100, saved, other, english, baseline, lastRead;
  const sql = async (query,args=[]) => (await db.query(query,args)).rows;
  const claims = { sub:id(1),role:'authenticated',aal:'aal1' };
  const call = async (name,payload,overrides={},role='authenticated') => {
    await sql("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({...claims,...overrides})]);
    await db.exec(`set role ${role}`);
    try { return (await sql(`select public.${name}($1::jsonb) as value`,[JSON.stringify(payload)]) )[0].value; }
    finally { await db.exec('reset role'); }
  };
  const command = payload => call('admin_language_draft_command',payload);
  const query = (payload,overrides,role) => call('admin_language_draft_read',payload,overrides,role);
  const propose = (changes,selectedBase=base) => ({ format:contract.LANGUAGE_DRAFT_FORMAT,requestId:id(sequence++),operation:'create',base:selectedBase,changes });
  const edit = (draft,changes) => ({ ...propose(changes),operation:'edit',draftId:draft.result.draftId,expectedRevision:draft.result.revision });
  const snapshot = async () => (await sql(`select jsonb_build_object(
    'drafts',(select jsonb_agg(to_jsonb(d) order by id) from language_private.drafts d),
    'revisions',(select jsonb_agg(to_jsonb(r) order by draft_id,revision) from language_private.revisions r),
    'receipts',(select jsonb_agg(to_jsonb(r) order by request_id) from language_private.receipts r),
    'intents',(select jsonb_agg(to_jsonb(i) order by intent_hash) from language_private.create_intents i),
    'audit',(select jsonb_agg(to_jsonb(a) order by id) from public.admin_actions a)) as value`))[0].value;
  const handler = gateway.createLanguageDraftReadHandler({authorize:async()=>({execute:async payload=>{
    try{return {data:await query(payload),error:null};}catch(error){return {data:null,error:{code:error.code,message:error.message}};}
  }})});
  const through = async payload => {
    const response=await handler(request(payload)); assert.equal(response.status,200); assert.equal(response.headers.get('cache-control'),'no-store');
    return response.json();
  };
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
    const initial='supabase/migrations/202606260001_initial_platform.sql';
    const audit='supabase/migrations/202607100017_admin_audit_and_review_guards.sql';
    await db.exec(block(initial,'do $$','do $$\nbegin\n  create type public.moderation_status'));
    await db.exec(block(initial,'create table if not exists public.profiles (','create table if not exists public.user_locations ('));
    await db.exec(block(initial,'create table if not exists public.admin_actions (','create or replace function public.touch_updated_at()'));
    await db.exec(block('supabase/migrations/202606290001_synthetic_user_metadata.sql','alter table public.profiles','\n\n'));
    await db.exec(block(audit,'create or replace function public.is_active_admin_profile(','create or replace function public.cleanup_admin_audit_dependents_for_unavailable_profile('));
    await db.exec(block(audit,'create or replace function public.guard_admin_action_active_admin()','create or replace function public.guard_moderation_status_event_admin_actor()'));
    await db.exec(`insert into auth.users values('${id(1)}');insert into public.profiles(user_id,role,status) values('${id(1)}','super_admin','active');`);
    await db.exec(fs.readFileSync(root+'schema.sql','utf8'));
    await check('Read companion installs only in the isolated database',async()=>{
      await db.exec(fs.readFileSync(root+'read.sql','utf8'));
      assert.equal((await sql("select count(*)::int n from pg_tables where schemaname='language_private'"))[0].n,6);
    });
    const entries=Object.fromEntries(Array.from({length:60},(_,n)=>[textId(n),{source:'Hello',translation:'Base',reviewReady:false}]));
    for(const [catalogId,selectedBase] of [[id(10),base],[id(11),baseEn]]) {
      await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
        [catalogId,selectedBase.locale,selectedBase.catalogHash,selectedBase.mappingHash,JSON.stringify(entries)]);
      await sql('insert into language_private.registry values($1,$2,true)',[selectedBase.locale,catalogId]);
    }
    saved=await command(propose(Array.from({length:55},(_,n)=>({id:textId(n),field:'comment',value:`Private ${n} \u0626\u06ce\u0645\u06d5\u200c`}))));
    other=await command(propose([{id:textId(0),field:'translation',value:'Another draft'}]));
    english=await command(propose([{id:textId(0),field:'comment',value:'English private comment'}],baseEn));
    await check('Anonymous and service roles have no read RPC or private helper access',async()=>{
      for(const role of ['anon','service_role']) await assert.rejects(()=>query(list(),{},role),{code:'42501'});
      for(const role of ['anon','authenticated','service_role']) {
        await db.exec(`set role ${role}`);
        try { await assert.rejects(()=>sql('select * from language_private.revisions'),{code:'42501'}); }
        finally { await db.exec('reset role'); }
      }
      assert.equal((await sql("select has_function_privilege('authenticated','language_private.revision_summary(bigint,text,text,uuid,text,timestamptz)','execute') as allowed"))[0].allowed,false);
    });
    await check('Every read operation requires current super-admin identity before payload validation',async()=>{
      for(const payload of [list(),read(saved.result.draftId),history(saved.result.draftId),null]) {
        await assert.rejects(()=>query(payload,{sub:null}),{code:'PT401',message:'UNAUTHORIZED'});
        for(const override of [{sub:id(99)},{role:'service_role'}])
          await assert.rejects(()=>query(payload,override),{code:'PT403',message:'FORBIDDEN'});
      }
    });
    await check('Demoted, inactive, deleted and synthetic profiles cannot read existing drafts',async()=>{
      for(const update of ["role='member'","status='suspended'","deleted_at=now()","is_synthetic_user=true"]) {
        await db.exec(`update public.profiles set ${update}`);
        for(const payload of [list(),read(saved.result.draftId),history(saved.result.draftId)])
          await assert.rejects(()=>query(payload),{code:'PT403',message:'FORBIDDEN'});
        await db.exec("update public.profiles set role='super_admin',status='active',deleted_at=null,is_synthetic_user=false");
      }
    });
    await check('Direct SQL repeats strict field, type, size and cursor-shape validation',async()=>{
      for(const payload of [null,[],list({limit:0}),list({limit:51}),list({limit:1.2}),list({limit:'2'}),list({extra:1}),list({state:'oops'}),
        read(saved.result.draftId,{after:textId(0)+':comment'}),read(saved.result.draftId,{revision:-1}),history(saved.result.draftId,{before:0}),
        read(saved.result.draftId,{revision:1,after:'bad'}),read(saved.result.draftId,{revision:1,after:null,actorId:id(99)})])
        await assert.rejects(()=>query(payload),{code:'PT400',message:'INVALID_REQUEST'});
      await assert.rejects(()=>query(list({extra:'x'.repeat(8192)})),{code:'PT413'});
    });
    baseline=await snapshot();
    await check('List is locale/state filtered with safe empty pages and metadata-only results',async()=>{
      const rows=await through(list()); assert.equal(rows.items.length,2); assert.equal(rows.next,null);
      assert.ok(rows.items.every(row=>row.base.locale===base.locale && row.sourceCurrent));
      assert.equal(JSON.stringify(rows).includes('Private'),false); assert.equal(JSON.stringify(rows).includes('cells'),false);
      assert.equal((await through(list({locale:'de-DE'}))).items.length,0);
      assert.equal((await through(list({state:'archived'}))).items.length,0);
      assert.equal((await through(list({locale:'en-US'}))).items[0].draftId,english.result.draftId);
    });
    await check('List keyset pages handle identical timestamps without duplicate drafts',async()=>{
      await sql('update language_private.drafts set created_at=$1',['2026-10-05T00:00:00Z']);
      const one=await through(list({limit:1})), two=await through(list({limit:1,after:one.next}));
      assert.equal(one.next,one.items[0].draftId); assert.equal(two.next,null);
      assert.notEqual(one.items[0].draftId,two.items[0].draftId);
      assert.equal((await through(list({limit:1,after:two.items[0].draftId}))).items.length,0);
      baseline=await snapshot();
    });
    await check('Unknown or wrong-locale list cursors and missing draft/revisions return bounded errors',async()=>{
      for(const after of [id(999),english.result.draftId]) await assert.rejects(()=>query(list({after})),{code:'PT400',message:'INVALID_CURSOR'});
      await assert.rejects(()=>query(read(id(999))),{code:'PT404',message:'DRAFT_NOT_FOUND'});
      await assert.rejects(()=>query(read(saved.result.draftId,{revision:99})),{code:'PT404',message:'REVISION_NOT_FOUND'});
      await assert.rejects(()=>query(history(saved.result.draftId,{before:99})),{code:'PT400',message:'INVALID_CURSOR'});
      await assert.rejects(()=>query(read(saved.result.draftId,{revision:1,after:textId(59)+':comment'})),{code:'PT400',message:'INVALID_CURSOR'});
    });
    await check('All 55 private cells are recoverable in bounded ordered pages with Sorani preserved',async()=>{
      let after=null; const cells=[];
      do { const page=await through(read(saved.result.draftId,{revision:1,after,limit:50}));
        assert.ok(page.items.length<=50); cells.push(...page.items);after=page.next;lastRead=page;
      } while(after);
      assert.equal(cells.length,55);assert.equal(new Set(cells.map(x=>x.id+':'+x.field)).size,55);
      assert.equal(cells[0].value,'Private 0 \u0626\u06ce\u0645\u06d5\u200c');
      assert.deepEqual(await snapshot(),baseline,'Reads never create audit, receipts, revisions or mutate a head');
    });
    await check('Continuation pins immutable cells while a newer revision becomes the current head',async()=>{
      const page=await through(read(saved.result.draftId,{limit:2}));
      const updated=await command(edit(saved,[{id:textId(0),field:'comment',value:'Edited comment'},{id:textId(2),field:'comment',value:'Edited later cell'}]));
      const next=await through(read(saved.result.draftId,{revision:page.revision.revision,after:page.next,limit:2}));
      assert.equal(next.draft.revision,2);assert.equal(next.revision.revision,1);assert.equal(next.items[0].value,'Private 2 \u0626\u06ce\u0645\u06d5\u200c');
      assert.equal((await through(read(saved.result.draftId))).items[0].value,'Edited comment'); saved=updated;
    });
    await check('Archived and stale-source drafts remain inspectable without permitting writes or rebasing',async()=>{
      saved=await command({format:contract.LANGUAGE_DRAFT_FORMAT,requestId:id(sequence++),operation:'archive',draftId:saved.result.draftId,expectedRevision:2,reason:'Archive review'});
      await db.exec("update language_private.registry set draft_enabled=false where locale='ckb-IQ'");
      const page=await through(read(saved.result.draftId));assert.equal(page.draft.state,'archived');assert.equal(page.draft.sourceCurrent,false);
      assert.equal(page.revision.reason,'Archive review');assert.deepEqual(page.draft.base,base);
      assert.equal((await through(list({state:'archived'}))).items.length,1);
      assert.equal((await through(read(saved.result.draftId,{revision:1}))).revision.state,'draft');
      await assert.rejects(()=>command(edit(saved,[{id:textId(0),field:'comment',value:'Unsafe'}])),{code:'PT409'});
    });
    await check('History is newest-first, bounded, cursor-checked and excludes translation/comment cells',async()=>{
      const first=await through(history(saved.result.draftId,{limit:2}));assert.deepEqual(first.items.map(x=>x.revision),[3,2]);assert.equal(first.next,2);
      const second=await through(history(saved.result.draftId,{before:first.next}));assert.deepEqual(second.items.map(x=>x.revision),[1]);assert.equal(second.next,null);
      assert.equal(JSON.stringify(first).includes('Edited comment'),false);assert.equal(JSON.stringify(first).includes('cells'),false);
      assert.equal((await through(history(saved.result.draftId,{before:1}))).items.length,0);
    });
    await check('Rotated or missing registry preserves the original catalog and readable historical text',async()=>{
      await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
        [id(12),base.locale,'e'.repeat(64),'f'.repeat(64),JSON.stringify(entries)]);
      await sql('update language_private.registry set catalog_id=$1,draft_enabled=true where locale=$2',[id(12),base.locale]);
      for(const missing of [false,true]) {
        if(missing)await sql('delete from language_private.registry where locale=$1',[base.locale]);
        const page=await through(read(saved.result.draftId,{revision:1}));assert.deepEqual(page.draft.base,base);
        assert.equal(page.draft.sourceCurrent,false);assert.equal(page.items[0].value,'Private 0 \u0626\u06ce\u0645\u06d5\u200c');
        assert.equal((await through(list())).items.length,2);
      }
    });
    await check('Malformed list/history ordering, filters, continuation and metadata are rejected',async()=>{
      const listed=await query(list()), historic=await query(history(saved.result.draftId));
      for(const value of [
        {...listed,items:[listed.items[0],listed.items[0]]},
        {...listed,items:[{...listed.items[0],base:baseEn}]},
        {...listed,items:[{...listed.items[0],sourceCurrent:'true'}]},
        {...listed,next:id(999)},
        {...listed,items:[{...listed.items[0],snapshotHash:'invalid'}]},
      ])assert.throws(()=>reads.projectLanguageDraftRead(value,list()));
      for(const value of [
        {...historic,items:[...historic.items].reverse()},
        {...historic,items:[historic.items[0],historic.items[0]]},
        {...historic,items:[{...historic.items[0],snapshotHash:'a'.repeat(64)}]},
        {...historic,items:[{...historic.items[0],actorId:id(1)+'\n'}]},
        {...historic,next:1},
      ])assert.throws(()=>reads.projectLanguageDraftRead(value,history(saved.result.draftId)));
      const filtered=await query(list({state:'draft'}));
      assert.throws(()=>reads.projectLanguageDraftRead(filtered,list({state:'archived'})));
    });
    await check('Internal SQL failures are redacted and do not change any draft data',async()=>{
      const before=await snapshot();
      const oid='language_private.revision_summary(bigint,text,text,uuid,text,timestamptz)';
      const definition=(await sql('select pg_get_functiondef($1::regprocedure) as value',[oid]))[0].value;
      try {
        await db.exec("create or replace function language_private.revision_summary(revision bigint,state text,snapshot_hash text,actor_id uuid,reason text,created_at timestamptz) returns jsonb language plpgsql as $$ begin raise exception 'private diagnostic'; end $$");
        await assert.rejects(()=>query(history(saved.result.draftId)),{code:'PT503',message:'DRAFT_UNAVAILABLE'});
        const response=await handler(request(read(saved.result.draftId)));assert.equal(response.status,503);
        assert.deepEqual(await response.json(),{error:'DRAFT_UNAVAILABLE'});
      } finally {await db.exec(definition);}
      assert.deepEqual(await snapshot(),before);
      assert.equal((await through(read(saved.result.draftId))).draft.revision,3);
    });
    await check('Gateway maps only safe SQL errors and rejects mismatched/malformed responses',async()=>{
      for(const [code,message,status] of [['PT404','DRAFT_NOT_FOUND',404],['PT404','REVISION_NOT_FOUND',404],['PT400','INVALID_CURSOR',400],['PT503','DRAFT_UNAVAILABLE',503],['42501','private detail',503]]) {
        const handle=gateway.createLanguageDraftReadHandler({authorize:async()=>({execute:async()=>({data:null,error:{code,message,details:'secret'}})})});
        const response=await handle(request(list()));assert.equal(response.status,status);assert.equal((await response.text()).includes('secret'),false);
      }
      const valid=await query(read(saved.result.draftId,{revision:1,limit:2}));
      for(const data of [null,{...valid,operation:'list'},{...valid,draft:{...valid.draft,draftId:id(999)}},
        {...valid,revision:{...valid.revision,revision:99}},{...valid,items:[...valid.items,valid.items[0]]},
        {...valid,next:textId(59)+':comment'},{...valid,items:[{...valid.items[0],value:'\ud800'}]},
        {...valid,items:[{...valid.items[0],value:'x'.repeat(2001)}]}]) {
        const handle=gateway.createLanguageDraftReadHandler({authorize:async()=>({execute:async()=>({data,error:null})})});
        const response=await handle(request(read(saved.result.draftId,{revision:1,limit:2})));assert.equal(response.status,503);
        assert.deepEqual(await response.json(),{error:'DRAFT_UNAVAILABLE'});
      }
      const withExtra={...valid,secret:'hidden',draft:{...valid.draft,rawCatalog:'hidden'},items:valid.items.map(item=>({...item,private:'hidden'}))};
      assert.equal(JSON.stringify(reads.projectLanguageDraftRead(withExtra,read(saved.result.draftId,{revision:1,limit:2}))).includes('hidden'),false);
    });
    await check('Gateway denies before body parsing, rejects methods/content types and bounds actual streams',async()=>{
      for(const status of [401,403]) {
        const denied=gateway.createLanguageDraftReadHandler({authorize:async()=>({status})});
        assert.equal((await denied(request('bad'))).status,status);
      }
      let called=0;const handle=gateway.createLanguageDraftReadHandler({authorize:async()=>{called++;return {execute:async()=>{throw Error('must not run');}};}});
      assert.equal((await handle(new Request('https://fixture.invalid'))).status,405);
      assert.equal((await handle(new Request('https://fixture.invalid',{method:'OPTIONS'}))).status,204);assert.equal(called,0);
      assert.equal((await handle(request(list(),{headers:{'Content-Type':'text/plain'}}))).status,415);
      assert.equal((await handle(request(new Uint8Array([0xff])))).status,400);
      assert.equal((await handle(request(list(),{headers:{'Content-Type':'application/json','Content-Length':'8193'}}))).status,413);
      const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(8193));}});
      assert.equal((await handle(request(stream,{duplex:'half',headers:{'Content-Type':'application/json','Content-Length':'1'}}))).status,413);
    });
    await check('Aborted requests never return a private result after the database completes',async()=>{
      const controller=new AbortController();const handle=gateway.createLanguageDraftReadHandler({authorize:async()=>({execute:async()=>{controller.abort();return {data:lastRead,error:null};}})});
      const response=await handle(request(read(saved.result.draftId),{signal:controller.signal}));assert.equal(response.status,499);
      assert.deepEqual(await response.json(),{error:'REQUEST_CANCELLED'});
    });
    await check('Read body deadline and early cancellation reuse the bounded stream gate',async()=>{
      let executed=0;
      const timedWriter=load(root+'gateway.ts',{'../../../packages/shared/src/languageDraftContract.ts':contract},{
        setTimeout:(fn,ms)=>{assert.equal(ms,15000);return setTimeout(fn,5);},clearTimeout,
      });
      const timed=load(root+'readGateway.ts',{...readImports,'./gateway.ts':timedWriter});
      const handle=timed.createLanguageDraftReadHandler({authorize:async()=>({execute:async()=>{executed++;return {data:null,error:null};}})});
      let cancelled=false;const stream=new ReadableStream({cancel(){cancelled=true;}});
      assert.equal((await handle(request(stream,{duplex:'half'}))).status,408);assert.equal(cancelled,true);
      const controller=new AbortController();controller.abort();
      assert.equal((await handle(request(list(),{signal:controller.signal}))).status,499);assert.equal(executed,0);
    });
    await check('Read composition uses verified existing-admin identity and only the authenticated read RPC',async()=>{
      let authorized=true;const calls=[];
      const auth=load(root+'handler.ts',{'./gateway.ts':writer,'../../functions/_shared/supabase.ts':{
        requireActiveAdmin:async(_req,options)=>{calls.push('verify');assert.equal(options.superAdminOnly,true);return authorized?{user:{id:id(1)},error:null}:{user:null,error:{status:401}};},
        createAuthenticatedClient:()=>{calls.push('user-client');return {rpc:async(name,args)=>{calls.push(name);assert.deepEqual(args,{payload:list()});return {data:await query(list()),error:null};}};},
      }});
      const candidate=load(root+'readHandler.ts',{'./handler.ts':auth,'./readGateway.ts':gateway});
      const run=patch=>candidate.handleLanguageDraftRead(request(list(),{headers:{'Content-Type':'application/json',Authorization:'Bearer invalid.'+Buffer.from(JSON.stringify({sub:id(1),role:'authenticated',aal:'aal2',exp:Date.now()/1000+60,...patch})).toString('base64url')+'.invalid'}}));
      for(const patch of [{sub:id(99)},{role:'service_role'},{exp:0}]){calls.length=0;assert.equal((await run(patch)).status,403);assert.deepEqual(calls,['verify']);}
      calls.length=0;assert.equal((await run({aal:'aal1'})).status,200);assert.deepEqual(calls,['verify','user-client','admin_language_draft_read']);
      authorized=false;calls.length=0;assert.equal((await run({})).status,401);assert.deepEqual(calls,['verify']);
      authorized=true;calls.length=0;assert.equal((await run({})).status,200);assert.deepEqual(calls,['verify','user-client','admin_language_draft_read']);
    });
    await check('Read functions have a fixed search path and no deployment entry point exists',async()=>{
      const config=(await sql("select proconfig from pg_proc where oid='public.admin_language_draft_read(jsonb)'::regprocedure"))[0].proconfig;
      assert.ok(config.includes('search_path=pg_catalog'));assert.ok(config.includes('lock_timeout=3s'));
      assert.ok(!fs.existsSync('supabase/functions/admin-language-drafts'));
      assert.ok(!fs.readFileSync(root+'readHandler.ts','utf8').includes('Deno.serve('));
      assert.ok(fs.existsSync('supabase/migrations/202610050001_c02_language_drafts_disabled.sql'));
    });
  } finally {await db.close();}
}
main().catch(error=>{if(!results.some(x=>x.status==='FAIL'))results.push({name:'Suite setup',status:'FAIL',detail:error.message});})
  .finally(()=>{
    const files=[contractFile,readContractFile,root+'schema.sql',root+'read.sql',root+'gateway.ts',root+'readGateway.ts',root+'handler.ts',root+'readHandler.ts',__filename];
    const report={checkedAt:new Date().toISOString(),ok:results.length>0&&results.every(x=>x.status==='PASS'),checks:results.length,
      scope:'Isolated PostgreSQL engine plus real Request/Response with injected identity. No live Auth, deployment or UI integration.',results,
      sources:files.map(file=>({file:path.relative(process.cwd(),path.resolve(file)).replaceAll('\\','/'),sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}))};
    const index=process.argv.indexOf('--out');if(index>=0){const out=process.argv[index+1];fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');}
    for(const row of results)console.log(`${row.status} ${row.name}${row.detail?': '+row.detail:''}`);
    console.log(JSON.stringify({ok:report.ok,checks:report.checks}));process.exitCode=report.ok?0:1;
  });
