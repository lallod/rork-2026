const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict'),Module=require('module');
const root=path.resolve(__dirname,'..'),app=path.join(root,'rork-2026-main/expo'),work=path.join(root,'tmp/c04-ci149'),out=path.join(root,'tmp/c04-gridoffline164-20261207');
const prior=JSON.parse(fs.readFileSync(path.join(root,'tmp/c04-gridfailure163-20261207/candidate.json'))),changed=['app/(tabs)/profile/index.tsx'];
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const mode=process.argv[2];assert(['prepare','build','sign'].includes(mode));
if(mode==='prepare'){
 assert(!fs.existsSync(out));assert.equal(prior.versionCode,163);assert.equal(prior.inventory.length,524);
 assert.equal(hash(path.join(root,'tmp/c04-gridfailure163-20261207.apk')),'ba828466290fa218c6dffad97b10650c546e7c0dc0d0149cdcfd4553261cdf7f');
 for(const x of prior.inventory)assert.equal(hash(path.join(work,x.file)),x.sha256,x.file);
 assert.deepEqual(Object.entries(prior.sourceControls).filter(([f,h])=>hash(path.join(app,f))!==h).map(([f])=>f).sort(),changed);
 fs.mkdirSync(out);for(const f of [...changed,'app.json','android/app/build.gradle']){const to=path.join(out,'prior163',f);fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(path.join(work,f),to,fs.constants.COPYFILE_EXCL);}
 for(const f of changed)fs.copyFileSync(path.join(app,f),path.join(work,f));
 const config=JSON.parse(fs.readFileSync(path.join(work,'app.json')));assert.equal(config.expo.android.versionCode,163);config.expo.android.versionCode=164;fs.writeFileSync(path.join(work,'app.json'),JSON.stringify(config,null,2)+'\n');
 const gradleFile=path.join(work,'android/app/build.gradle'),gradle=fs.readFileSync(gradleFile,'utf8');assert.equal((gradle.match(/versionCode 163/g)||[]).length,1);fs.writeFileSync(gradleFile,gradle.replace('versionCode 163','versionCode 164'));
 const inventory=prior.inventory.map(x=>({file:x.file,bytes:fs.statSync(path.join(work,x.file)).size,sha256:hash(path.join(work,x.file))}));
 assert.deepEqual(inventory.filter((x,i)=>x.sha256!==prior.inventory[i].sha256).map(x=>x.file).sort(),[...changed,'app.json'].sort());
 fs.writeFileSync(path.join(out,'candidate.json'),JSON.stringify({...prior,taskIds:['B01','C04'],at:new Date().toISOString(),versionCode:164,priorVersionCode:163,sourceCandidate:'Exact163 plus N150 profile read failure/loading feedback and retry; native acceptance pending',inventory,sourceControls:Object.fromEntries(Object.keys(prior.sourceControls).map(f=>[f,hash(path.join(app,f))])),changedProductSources:changed,preserved163ProductDelta:prior.changedProductSources,candidateOnlyChanges:['app.json: android.versionCode=164'],priorSourceArchive:'tmp/c04-gridoffline164-20261207/prior163',installed:false,nativeAcceptance:false},null,2)+'\n',{flag:'wx'});
 console.log('Prepared164; own grid read-state correction; prior163 preserved.');process.exit(0);
}
const priorRunner=path.join(__dirname,'c04-n118-153-build-20261128.cjs');
let source=fs.readFileSync(priorRunner,'utf8');source=source.slice(source.indexOf('const priorRunner='));
source=source.replaceAll('c04-n118-153-20261128','c04-gridoffline164-20261207').replaceAll('kurdlove-n118-153@2026-11-28','kurdlove-gridoffline164@2026-12-07').replaceAll("versionCode='153'","versionCode='164'").replaceAll('versionCode: 153','versionCode: 164').replaceAll('candidate153-','candidate164-').replaceAll('c04-failed-case-fixes152-20261128.apk','c04-gridfailure163-20261207.apk').replaceAll('12b9fe40719d9d695c6cca7ff123600e07df46810256ccb970fdaaaafc119129','ba828466290fa218c6dffad97b10650c546e7c0dc0d0149cdcfd4553261cdf7f').replaceAll('B01/C04 N118','B01/C04 N150');
const prefix=`const fs=require('fs'),path=require('path'),assert=require('assert/strict'),Module=require('module');const root=${JSON.stringify(root)},out=${JSON.stringify(out)},mode=${JSON.stringify(mode)};\n`;
const loaded=new Module(priorRunner,module);loaded.filename=priorRunner;loaded.paths=module.paths;loaded._compile(prefix+source,priorRunner);
