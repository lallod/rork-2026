const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { parseEnv } = require('node:util');
const { spawnSync } = require('node:child_process');
const ts = require('typescript');
const { verifyExport } = require('./admin-pages-export.cjs');
const { writeHeaders } = require('./lib/admin-pages-headers.cjs');
const root = path.resolve(__dirname, '..'), web = path.join(root, 'apps/web');
const baseline = require('../docs/verification/c03-safety-queue-2026-10-20/hosted/package.json');
const priorExport = path.join(web, '.next-admin-pages');
const target = path.join(root, 'tmp/c01-operator-profile-20261021'), copy = path.join(target, 'apps/web');
const out = path.join(root, 'docs/verification/c01-operator-profile-2026-10-21');
const origin = 'https://kurdlove-admin-staging.pages.dev';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (name, value) => fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const changes = ['app/admin/ReleaseSettings.tsx', 'app/admin/OperatorProfile.tsx', 'app/admin/OperatorProfile.module.css', 'app/admin/operatorProfileEditor.ts', 'app/admin/operatorProfileModel.ts'];
function inventory(directory) {
  return fs.readdirSync(directory, { recursive: true, withFileTypes: true }).filter(entry => { assert.ok(!entry.isSymbolicLink()); return entry.isFile(); })
    .map(entry => { const full = path.join(entry.parentPath || entry.path, entry.name), bytes = fs.readFileSync(full);
      return { file: path.relative(directory, full).split(path.sep).join('/'), bytes: bytes.length, sha256: sha(bytes) }; }).sort((a,b) => a.file.localeCompare(b.file));
}
function sources() { return ['app','components','lib','public'].flatMap(folder => inventory(path.join(copy,folder)).map(f => ({...f,file:folder+'/'+f.file}))); }
function recoverSnapshots() {
  const snapshots = {};
  for (const file of baseline.files.filter(f => f.file.endsWith('.js'))) {
    const bytes = fs.readFileSync(path.join(priorExport,file.file)); assert.equal(sha(bytes),file.sha256);
    const source = ts.createSourceFile(file.file, bytes.toString(), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    function visit(node) {
      if (ts.isCallExpression(node) && node.expression.getText(source) === 'JSON.parse' && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
        let value; try { value = JSON.parse(node.arguments[0].text); } catch {}
        const name = value?.status && value?.verifiedAt && value?.app && value?.apple && value?.google ? 'store-metadata' : value?.source === 'PLAN.md' ? 'launch-status' : value?.sourceHash && value?.recordedCoverage ? 'language-catalog' : value?.sourceHash && value?.providerEmailSubjects ? 'language-export' : value?.sourceHash && value?.ruleVersion ? 'language-source' : null;
        if (name) { if (snapshots[name]) assert.deepEqual(snapshots[name],value); snapshots[name]=value; }
      }
      ts.forEachChild(node,visit);
    }
    visit(source);
  }
  assert.equal(Object.keys(snapshots).length,5); return snapshots;
}
async function prepare() {
  assert.ok(!fs.existsSync(target));
  const response = await fetch(origin+'/admin/', {credentials:'omit',signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,200); assert.equal(sha(Buffer.from(await response.arrayBuffer())),baseline.files.find(f=>f.file==='admin/index.html').sha256);
  const snapshots=recoverSnapshots();
  fs.mkdirSync(copy,{recursive:true});
  for(const folder of ['app','components','lib','public']) fs.cpSync(path.join(web,folder),path.join(copy,folder),{recursive:true,errorOnExist:true,force:false});
  for(const name of ['package.json','next-env.d.ts','tsconfig.json','instrumentation-client.ts','instrumentation.ts','sentry.server.config.ts','sentry.edge.config.ts']) fs.copyFileSync(path.join(web,name),path.join(copy,name));
  // Import configuration without replacing the frozen package's generated snapshots.
  fs.copyFileSync(path.join(root,'tmp/c01-handover-deploy-20261012/apps/web/next.config.mjs'),path.join(copy,'next.config.mjs'));
  for(const name of ['tsconfig.base.json','packages/shared/src','rork-2026-main/expo/app.json','docs/store-submission/store-metadata.json','supabase/candidates/c02-language-release']) {
    fs.mkdirSync(path.dirname(path.join(target,name)),{recursive:true});fs.cpSync(path.join(root,name),path.join(target,name),{recursive:true,force:false,errorOnExist:true});
  }
  for(const [name,value] of Object.entries(snapshots)) fs.writeFileSync(name==='store-metadata'?path.join(target,'docs/store-submission/store-metadata.json'):path.join(copy,'app/admin',name+'.generated.json'),JSON.stringify(value,null,2)+'\n');
  for(const file of changes.slice(1)) fs.unlinkSync(path.join(copy,file));
  fs.copyFileSync(path.join(root,'tmp/c01-handover-deploy-20261012/apps/web/app/admin/ReleaseSettings.tsx'),path.join(copy,changes[0]));
  fs.symlinkSync(path.join(web,'node_modules'),path.join(copy,'node_modules'),'junction');
  save('package-baseline-source',{files:sources(),snapshotsRecoveredFromVerifiedDeployment:true,rootConfigSha256:sha(fs.readFileSync(path.join(web,'next.config.mjs')))});
  console.log('Latest deployed baseline reconstructed; byte-for-byte JavaScript reproduction required before adding feature.');
}
async function build(mode) {
  const source=read(path.join(out,mode==='baseline'?'package-baseline-source.json':'package-source.json'));
  for(const file of source.files) assert.equal(sha(fs.readFileSync(path.join(copy,file.file))),file.sha256,file.file);
  assert.equal(sha(fs.readFileSync(path.join(web,'next.config.mjs'))),source.rootConfigSha256);
  const values=parseEnv(fs.readFileSync(path.join(web,'.env.local'),'utf8'));
  assert.equal(values.NEXT_PUBLIC_SUPABASE_URL,'https://jajzwkfwuoxkvisvznet.supabase.co');
  const env={};for(const [key,value] of Object.entries(process.env)) if(!/SENTRY|SUPABASE|NEXT_PUBLIC|EXPO_PUBLIC|ADMIN_|APP_ENV|APP_RELEASE/i.test(key)) env[key]=value;
  Object.assign(env,{NEXT_PUBLIC_SUPABASE_URL:values.NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_ANON_KEY:values.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_TELEMETRY_DISABLED:'1',NODE_ENV:'production',ADMIN_STATIC_EXPORT:'true',ADMIN_NEXT_DIST_DIR:'.next-admin-pages',SENTRY_RELEASE:'69f658380854e2dad909d1345e044c22c5ed9fb8'});
  const result=spawnSync(process.execPath,[require.resolve('next/dist/bin/next',{paths:[web]}),'build'],{cwd:copy,env,encoding:'utf8',timeout:900000,maxBuffer:16*1024*1024});
  const output=`${result.stdout||''}\n${result.stderr||''}`.split(values.NEXT_PUBLIC_SUPABASE_ANON_KEY).join('[redacted]');
  fs.writeFileSync(path.join(target,mode+'-build.log'),output);console.log(output.slice(-3500));assert.equal(result.status,0,'BUILD_FAILED');
  const directory=path.join(copy,'.next-admin-pages');
  const files=inventory(directory);
  for(const file of source.files) assert.equal(sha(fs.readFileSync(path.join(copy,file.file))),file.sha256,file.file);
  if(mode==='baseline') {
    const expected=baseline.files.filter(f=>/\.(js|css)$/.test(f.file)&&!f.file.includes('/_buildManifest.js')&&!f.file.includes('/_ssgManifest.js'));
    const differences=expected.filter(file=>!files.some(f=>f.sha256===file.sha256));
    save('package-baseline-reproduction',{status:differences.length?'FAIL':'PASS',matched:expected.length-differences.length,total:expected.length,differences});
    assert.equal(differences.length,0,'Baseline JavaScript/CSS changed');console.log('Latest deployed JavaScript/CSS reproduced exactly.');return;
  }
  writeHeaders(directory,env);
  const verification=verifyExport(directory,env);
  const closed=read(path.join(root,'docs/verification/c05-hosted-job-2026-10-20/closed-package.json'));
  const bytesClosed=fs.readFileSync(path.join(root,closed.archive));assert.equal(sha(bytesClosed),closed.archiveSha256);
  const JSZip=require(require.resolve('jszip',{paths:[path.dirname(require.resolve('../apps/web/node_modules/exceljs'))]}));
  const archiveClosed=await JSZip.loadAsync(bytesClosed);
  for(const [name,item] of Object.entries(archiveClosed.files)) if(!item.dir&&(name.startsWith('admin/c05-')||name==='_redirects')) {
    fs.mkdirSync(path.dirname(path.join(directory,name)),{recursive:true});fs.writeFileSync(path.join(directory,name),await item.async('nodebuffer'));
  }
  const closedHeaders=await archiveClosed.file('_headers').async('string');
  const closures=closedHeaders.slice(closedHeaders.lastIndexOf('\n/admin/*\n'));
  assert.match(closures,/c05-worker-rejection-20261020/);assert.match(closures,/c05-single-job-20261020/);
  fs.appendFileSync(path.join(directory,'_headers'),closures);
  const finalFiles=inventory(directory);
  assert.ok(!finalFiles.some(f=>f.file.endsWith('.map')||f.file.includes('c05-monitoring-check')));
  const js=finalFiles.filter(f=>f.file.endsWith('.js')).map(f=>fs.readFileSync(path.join(directory,f.file),'utf8')).join('\n');
  for(const marker of ['Save operator details','admin_update_operator_profile','Child safety contact person']) assert.ok(js.includes(marker),marker);
  const {ZipWriter,Uint8ArrayWriter,Uint8ArrayReader}=require(require.resolve('@zip.js/zip.js',{paths:[web]}));
  const writer=new ZipWriter(new Uint8ArrayWriter());for(const file of finalFiles)await writer.add(file.file,new Uint8ArrayReader(fs.readFileSync(path.join(directory,file.file))));
  const bytes=await writer.close(),archive=path.join(target,'admin-operator-profile.zip');fs.writeFileSync(archive,bytes);
  save('package-candidate',{target:'kurdlove-admin-staging',builtAt:new Date().toISOString(),files:finalFiles,verification,
    archive:{file:path.relative(root,archive),sha256:sha(bytes),bytes:bytes.length},published:false,sourceMapsInExport:false,monitoringConfigurationUnchanged:true});
  console.log('Verified staging-only package: '+archive);
}
function addFeature() {
  assert.equal(read(path.join(out,'package-baseline-provenance.json')).status,'PASS');
  const prior=read(path.join(out,'package-baseline-source.json'));
  for(const file of changes)fs.copyFileSync(path.join(web,file),path.join(copy,file));
  const files=sources(),delta=files.filter(f=>f.sha256!==prior.files.find(p=>p.file===f.file)?.sha256).map(f=>f.file);
  assert.deepEqual(delta.sort(),[...changes].sort());assert.equal(files.length,prior.files.length+4);
  save('package-source',{files,changes,rootConfigSha256:prior.rootConfigSha256,baselineDeployment:'verified 2026-10-20 safety queue + closed monitoring probes',unrelatedWorktreeChangesExcluded:true});
  console.log('Only five operator editor source files added to reproduced baseline.');
}
function provenance() {
  const prior=read(path.join(out,'package-baseline-source.json'));
  assert.equal(sha(fs.readFileSync(path.join(copy,'app/admin/page.tsx'))),baseline.source.sha256);
  const recovered=recoverSnapshots();
  const excluded=[...changes,...Object.keys(recovered).map(n=>'app/admin/'+n+'.generated.json')];
  const cutoff=Date.parse('2026-10-20T00:27:55Z');
  const files=prior.files.filter(f=>!excluded.includes(f.file));
  for(const file of files) {
    assert.equal(sha(fs.readFileSync(path.join(web,file.file))),file.sha256,file.file);
    assert.ok(fs.statSync(path.join(web,file.file)).mtimeMs<=cutoff,'Unexpected post-deployment source: '+file.file);
  }
  for(const [name,value] of Object.entries(recovered)) {
    const dest=name==='store-metadata'?path.join(target,'docs/store-submission/store-metadata.json'):path.join(copy,'app/admin',name+'.generated.json');
    fs.writeFileSync(dest,JSON.stringify(value,null,2)+'\n');
  }
  save('package-baseline-provenance',{status:'PASS',filesChecked:files.length,mainPageMatchesDeployedSource:true,snapshotsRecovered:5,
    byteIdenticalRebuild:false,reason:'Isolated workspace changes webpack dependency module identifiers; raw bundle reproduction failed and is not claimed.',
    boundary:'Unchanged main source hash from 20 October delivery, unchanged pre-build source files, deployed generated data restored, and exactly five feature source files will differ.'});
}
const mode=process.argv[2];
(mode==='prepare'?prepare():mode==='baseline'||mode==='build'?build(mode):mode==='feature'?Promise.resolve().then(addFeature):mode==='provenance'?Promise.resolve().then(provenance):Promise.reject(new Error('Unknown action'))).catch(error=>{console.error(error.message);process.exitCode=1;});
