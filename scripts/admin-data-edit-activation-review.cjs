const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { parse } = require('csv-parse/sync');
const pkg = require('./admin-data-edit-package.cjs');
const activation = require('./admin-data-edit-activate.cjs');
const oldBase = pkg.OUT + '/auth-inventory';
const newBase = activation.OUT + '/inventory';
const acceptancePath = path.join(pkg.ROOT,'docs/i18n/current-inventory-acceptance.json');
const previous = JSON.parse(fs.readFileSync(acceptancePath,'utf8'));
assert.equal(previous.evidence,pkg.OUT+'/auth-inventory-review.json');
const inspection = pkg.read(newBase+'/inspection.json');
const norm = value => pkg.hash(value.replaceAll('\r\n','\n'));
const unzip = (base,name) => zlib.gunzipSync(pkg.bytes(base+'/'+name+'.gz')).toString('utf8');
for(const prior of previous.files){
  const current = inspection.files.find(row=>row.name===prior.name);
  assert.equal(norm(unzip(oldBase,prior.name)),prior.currentSha256);
  assert.equal(current.previousAcceptedSha256,prior.currentSha256);
  assert.equal(current.historicalSha256,prior.historicalSha256);
  assert.equal(norm(unzip(newBase,prior.name)),current.currentSha256);
  assert.equal(norm(pkg.bytes('docs/i18n/'+prior.name).toString()),prior.historicalSha256);
}
function counts(base){
  const values = new Map();
  for(const row of parse(unzip(base,'translation-source-occurrences.csv'),{columns:true,skip_empty_lines:true})){
    const key=JSON.stringify([row.file,row.property_or_context,row.source_text,row.kind,row.disposition,row.reason]);
    values.set(key,(values.get(key)||0)+1);
  }
  return values;
}
const before=counts(oldBase),after=counts(newBase);
const changes=[...new Set([...before.keys(),...after.keys()])].flatMap(key=>{
  const delta=(after.get(key)||0)-(before.get(key)||0);if(!delta)return [];
  const [file,context,text,kind,disposition,reason]=JSON.parse(key);return [{file,context,text,kind,disposition,reason,delta}];
});
assert.ok(changes.length>0&&changes.every(row=>row.file==='apps/web/app/admin/launch-status.generated.json'));
const member=inspection.files.find(row=>row.name==='translation-worklist-user-app.csv');
assert.equal(member.currentSha256,member.previousAcceptedSha256);
if(process.argv[2]==='inspect'){
  activation.save('inventory-review',{schemaVersion:1,date:'2026-10-22',taskIds:['C03','B02','C02'],
    previousEvidence:previous.evidence,previousSnapshot:oldBase+'/',currentSnapshot:newBase+'/',
    approved:false,translationQualityApproval:false,changes,
    changedFiles:inspection.files.filter(row=>row.changedSinceAcceptance).map(row=>row.name),
    historicalInputsPreserved:previous.files.length,memberWorklistUnchanged:true,
    purpose:'Review only generated plan status/evidence changes after C03 activation. No member text, translation or product-source change.',
    frozenPackageUnchanged:true,authority:'Evidence only. PLAN.md is the sole plan.'});
  console.log(JSON.stringify(changes.map(({text,...row})=>({...row,textPreview:text.slice(0,350),textLength:text.length})),null,2));
}else{
  assert.equal(process.argv[2],'accept');
  const reviewed=pkg.read(activation.OUT+'/inventory-review.json');
  assert.equal(reviewed.approved,true);assert.deepEqual(reviewed.changes,changes);
  const next={...previous,date:'2026-10-22',evidence:activation.OUT+'/inventory-review.json',
    files:inspection.files.map(({name,historicalSha256,currentSha256})=>({name,historicalSha256,currentSha256}))};
  const temporary=acceptancePath+'.c03-activation.tmp';
  try{fs.writeFileSync(temporary,JSON.stringify(next,null,2)+'\n',{flag:'wx'});fs.renameSync(temporary,acceptancePath);}
  finally{if(fs.existsSync(temporary))fs.unlinkSync(temporary);}
  console.log('Generated plan status inventory reconciled; historical inputs and member worklist preserved.');
}
