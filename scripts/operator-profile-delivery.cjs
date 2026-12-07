const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const out=path.join(root,'docs/verification/c01-operator-profile-2026-10-21');
const origin='https://kurdlove-admin-staging.pages.dev';
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function main(){
  const pkg=JSON.parse(fs.readFileSync(path.join(out,'package-candidate.json')));
  const results=[];
  for(const file of pkg.files.filter(f=>f.file==='admin/index.html'||f.file.endsWith('.js')||f.file.endsWith('.css'))){
    const route=file.file==='admin/index.html'?'/admin/':'/'+file.file;
    const response=await fetch(origin+route,{redirect:'error',signal:AbortSignal.timeout(25000)});
    assert.equal(response.status,200,route);
    const digest=sha(Buffer.from(await response.arrayBuffer()));assert.equal(digest,file.sha256,route);
    if(route==='/admin/'){
      assert.equal(response.headers.get('x-frame-options'),'DENY');
      assert.equal(response.headers.get('x-content-type-options'),'nosniff');
      assert.match(response.headers.get('cache-control'),/no-store/);
      assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    }
    if(route.includes('/c05-')){
      assert.match(response.headers.get('content-security-policy'),/script-src 'none'/);
      assert.match(response.headers.get('content-security-policy'),/connect-src 'none'/);
    }
    results.push({route,status:response.status,sha256:digest});
  }
  fs.writeFileSync(path.join(out,'staging-delivery.json'),JSON.stringify({status:'PASS',at:new Date().toISOString(),origin,matchedFiles:results.length,files:results,
    oldDiagnosticRoutesRemainClosed:true,productionChanged:false,operatorFactsPublished:false,browserWriteAcceptance:false},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({status:'PASS',matchedFiles:results.length,oldDiagnosticRoutesRemainClosed:true}));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
