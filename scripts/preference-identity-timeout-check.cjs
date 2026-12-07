const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const results = [];
function deferred() { let resolve, reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject}; }
function fixture() {
  const pending = deferred(), requests = [], timers = new Map(), clients = [];
  let sequence = 0;
  const api = loadSource('rork-2026-main/expo/lib/supabase/client.ts', {
    imports: {
      '@supabase/supabase-js': { createClient(url, key, options) {
        clients.push(options);
        return { auth: { getUser(token) {
          assert.equal(token, 'fixture-token');
          return options.global.fetch(url + '/auth/v1/user', { headers: { Authorization: 'Bearer ' + token } });
        } } };
      } },
      'react-native': { Platform: { OS: 'android' } },
      './authStorage': { authStorage: {} },
    },
    globals: {
      process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://test.invalid', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'public-fixture', EXPO_PUBLIC_AUTH_PROVIDER: 'supabase' } },
      AbortController,
      setTimeout(fn, ms) { assert.equal(ms, 10000); timers.set(++sequence, fn); return sequence; },
      clearTimeout(id) { timers.delete(id); },
      fetch(input, init) { requests.push({input,init}); return pending.promise; },
    },
  });
  return { api, pending, requests, timers, clients, timeout() { [...timers.values()].forEach(fn => fn()); } };
}
async function check(name, run) { try { await run(); results.push({name,status:'PASS'}); } catch(error) { results.push({name,status:'FAIL',message:error.message}); } }
async function main() {
  await check('Successful explicit-token verification keeps the shared session client untouched', async () => {
    const f=fixture(); const promise=f.api.verifySupabaseAccessToken('fixture-token');
    const result={ data:{user:{id:'member-a'}},error:null }; f.pending.resolve(result);
    assert.equal(await promise,result); assert.equal(f.timers.size,0);
    assert.equal(f.clients[0].auth.persistSession,true);
    assert.equal(f.clients[1].auth.persistSession,false);
    assert.equal(f.clients[1].auth.autoRefreshToken,false);
    assert.equal(f.requests[0].init.signal.aborted,false);
  });
  await check('Ten-second deadline aborts the HTTP request even if the native fetch never settles', async () => {
    const f=fixture(); const pending=f.api.verifySupabaseAccessToken('fixture-token');
    const rejected=assert.rejects(pending,/timed out/); f.timeout(); await rejected;
    assert.equal(f.requests[0].init.signal.aborted,true); assert.equal(f.timers.size,0);
    f.pending.resolve({data:{user:{id:'member-a'}},error:null});
    await Promise.resolve(); assert.equal(f.timers.size,0);
  });
  await check('Network rejection releases the deadline without changing authentication state', async () => {
    const f=fixture(); const pending=f.api.verifySupabaseAccessToken('fixture-token');
    const rejected=assert.rejects(pending,/offline/); f.pending.reject(new Error('offline')); await rejected;
    assert.equal(f.timers.size,0); assert.equal(f.clients.length,2);
  });
  await check('Missing tokens never create an identity request', async () => {
    const f=fixture(); await assert.rejects(f.api.verifySupabaseAccessToken(''),/Not signed in/);
    assert.equal(f.requests.length,0); assert.equal(f.timers.size,0);
  });
  await check('A new preference save clears old success before starting its mutation', async () => {
    const file='rork-2026-main/expo/app/settings-detail.tsx';
    const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
    let target;
    function visit(node) { if(ts.isFunctionDeclaration(node)&&node.name?.text==='savePreference') target=node; ts.forEachChild(node,visit); }
    visit(source); assert.ok(target);
    const events=[];
    const action=evaluate('export '+target.getText(source),file,{globals:{
      settingsAccount:{userId:'member-a',isCurrent:()=>true},pendingPreferenceKeys:new Set(),
      isLiveMode:true,liveCurrentUserId:'member-a',canSelectPremiumVisibility:false,
      setSaveNotice:value=>events.push(['notice',value]),setPreferencePending:(...args)=>events.push(['pending',...args]),
      preferencesMutation:{mutate:()=>events.push(['mutate'])},
    }});
    action.savePreference({notifications:{Sounds:false}});
    assert.deepEqual(events,[['notice',null],['pending','settings',true],['mutate']]);
  });
  console.log(JSON.stringify({status:results.every(r=>r.status==='PASS')?'PASS':'FAIL',checks:results},null,2));
  if(results.some(r=>r.status!=='PASS')) process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
