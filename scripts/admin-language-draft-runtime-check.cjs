const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {sourceManifest,outputPath}=require('./admin-language-draft-package.cjs');
const root=path.resolve(__dirname,'..');
const testFile='scripts/admin-language-draft-runtime-test.ts';
const config='supabase/candidates/c02-language-drafts/deno.json';
const argv=process.argv.slice(2);
assert.equal(argv.length,4,'Use --deno <installed executable> --out <new workspace evidence file>');
assert.equal(argv[0],'--deno');assert.equal(argv[2],'--out');
const binary=path.resolve(argv[1]),out=outputPath(argv.slice(2));
assert.ok(fs.existsSync(binary));
const env={...process.env,NO_COLOR:'1',DENO_NO_UPDATE_CHECK:'1'};
for(const key of Object.keys(env))if(key.startsWith('SUPABASE_')||key==='ADMIN_REQUIRE_MFA')delete env[key];
const options={cwd:root,env,encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:2*1024*1024};
const version=spawnSync(binary,['--version'],options);
assert.equal(version.status,0);assert.match(version.stdout,/^deno 2\.9\.6 /);
const args=['test','--config',config,'--frozen','--cached-only','--allow-net=127.0.0.1',
  '--allow-env=SUPABASE_URL,SUPABASE_ANON_KEY,SUPABASE_SERVICE_ROLE_KEY,ADMIN_REQUIRE_MFA',testFile];
const result=spawnSync(binary,args,options);
const sources=sourceManifest().concat([testFile,'scripts/admin-language-draft-runtime-check.cjs'].map(file=>{
  const content=fs.readFileSync(path.join(root,file));return {file,bytes:content.length,sha256:crypto.createHash('sha256').update(content).digest('hex')};
}));
const report={ok:result.status===0&&!result.error,checkedAt:new Date().toISOString(),scope:'Actual Deno/SDK against loopback HTTP fixtures, not live Supabase Auth/MFA or deployed Edge runtime',
  version:version.stdout.trim(),permissions:args.filter(arg=>arg.startsWith('--allow-')),exitCode:result.status,
  error:result.error?.code||null,stdout:result.stdout,stderr:result.stderr,sources};
outputPath(argv.slice(2));
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({ok:report.ok,exitCode:report.exitCode,out:path.relative(root,out)}));
if(!report.ok)process.exitCode=1;
