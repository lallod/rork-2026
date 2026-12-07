const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const evidenceRead = new Map();
const currentHashes = new Map();

function readJson(file) {
  const bytes = fs.readFileSync(path.join(root, file));
  evidenceRead.set(file, hash(bytes));
  return JSON.parse(bytes);
}

function currentHash(file) {
  if (currentHashes.has(file)) return currentHashes.get(file);
  if (!file || path.isAbsolute(file) || file.includes('..') || /(^|\/)\.env(?!\.example$)/.test(file)) throw new Error('Unsafe source path');
  const full = path.join(root, file);
  if (!fs.existsSync(full)) return null;
  const resolved = fs.realpathSync(full);
  if (path.relative(root, resolved).startsWith('..')) throw new Error('Source escaped workspace');
  const value = hash(fs.readFileSync(resolved));
  currentHashes.set(file, value);
  return value;
}

function sourcePairs(value, at = '') {
  if (!value || typeof value !== 'object') return [];
  const out = [];
  const migrationName = /^\d{12}$/.test(value.version || '') && /^[a-z0-9_]+$/.test(value.name || '') && value.sqlSha256
    ? `${value.version}_${value.name}.sql` : null;
  const file = value.file || value.path || value.migration || migrationName;
  const sha = value.sha256 || value.sqlSha256 || value.migrationSha256 || value.sourceSha256;
  if (typeof file === 'string' && /^[a-f0-9]{64}$/.test(sha || '')) out.push({file,sha256:sha,pointer:at});
  for (const [key, item] of Object.entries(value)) {
    const next = `${at}/${key.replaceAll('~','~0').replaceAll('/','~1')}`;
    if (/\.(sql|ts|toml)$/.test(key) && typeof item === 'string' && /^[a-f0-9]{64}$/.test(item)) out.push({file:key,sha256:item,pointer:next});
    else if (item && typeof item === 'object') out.push(...sourcePairs(item, next));
  }
  return out;
}

function compareFiles(files, prefix = '') {
  return files.map(item => {
    const file = prefix + item.file;
    const actual = currentHash(file);
    return {file,expected:item.sha256,actual,match:actual === item.sha256};
  });
}

function selfTest() {
  const sha = 'a'.repeat(64);
  assert.deepEqual(sourcePairs({file:'a.sql',sqlSha256:sha}),[{file:'a.sql',sha256:sha,pointer:''}]);
  assert.equal(sourcePairs({file:'a.sql',sha256:'short'}).length,0);
  assert.equal(sourcePairs({sourceControls:{'dir/a.sql':sha}})[0].file,'dir/a.sql');
  assert.equal(sourcePairs({nested:[{file:'a.sql',sha256:sha}]})[0].pointer,'/nested/0');
  assert.equal(sourcePairs({candidate:{path:'a.sql',sha256:sha}}).length,1);
  assert.equal(sourcePairs({file:'a.sql',status:'PASS'}).length,0);
  assert.equal(sourcePairs(null).length,0);
  assert.equal(sourcePairs({unrelated:'private text'}).length,0);
  assert.equal(sourcePairs({file:'a.sql',sourceSha256:sha})[0].sha256,sha);
  assert.equal(sourcePairs({migration:'a.sql',migrationSha256:sha})[0].file,'a.sql');
  assert.equal(sourcePairs({version:'202610070001',name:'c02_language_review_release_disabled',sqlSha256:sha})[0].file,'202610070001_c02_language_review_release_disabled.sql');
  assert.equal(sourcePairs({version:'202610070001',name:'../unsafe',sqlSha256:sha}).length,0);
  assert.equal(sourcePairs({version:'202610070001',name:'example',sourceSha256:sha}).length,0);
  assert.equal(sourcePairs({sourceHashes:{'supabase/functions/example/index.ts':sha}})[0].file,'supabase/functions/example/index.ts');
  console.log(JSON.stringify({result:'PASS_EVIDENCE_PARSER',assertions:14,appTests:0}));
}

function main() {
  const base = 'docs/verification/c04-candidate146-github-2026-11-17/';
  const source = readJson(base + 'source-selection.json');
  const inputs = readJson(base + 'binding-evidence-inputs.json');
  const migrations = source.entries.filter(x => x.category === 'migration-source-not-live-attestation');
  const backend = source.entries.filter(x => x.category === 'backend-source-not-live-attestation');
  const backendFound = new Map(backend.map(x => [x.path,[]]));
  const known = new Map(migrations.map(x => [x.path,x]));
  const byName = new Map(migrations.map(x => [path.posix.basename(x.path),x.path]));
  assert.equal(byName.size, migrations.length, 'Ambiguous migration basenames');
  const found = new Map(migrations.map(x => [x.path,[]]));
  for (const file of inputs.files) {
    const receipt = readJson(file);
    for (const pair of sourcePairs(receipt)) {
      const reference = {evidence:file,pointer:pair.pointer,sha256:pair.sha256,status:receipt.status || receipt.result || null,recordedAt:receipt.at || receipt.capturedAt || receipt.recordedAt || receipt.date || null};
      const backendPath = backendFound.has(pair.file) ? pair.file : `supabase/functions/${pair.file}`;
      if (backendFound.has(backendPath)) backendFound.get(backendPath).push(reference);
      const canonical = known.has(pair.file) ? pair.file : byName.get(pair.file);
      if (!canonical) continue;
      found.get(canonical).push(reference);
    }
  }
  const migrationBindings = migrations.map(item => {
    const current = currentHash(item.path);
    const refs = found.get(item.path);
    const matching = refs.filter(x => x.sha256 === current);
    return {file:item.path,currentSha256:current,matchesPriorInventory:current === item.sha256,sourceEvidence:matching,otherRecordedHashes:[...new Set(refs.filter(x=>x.sha256 !== current).map(x=>x.sha256))],result:matching.length?'MATCHED_HISTORICAL_SOURCE_HASH':'NO_HASH_MATCH_IN_SELECTED_RECEIPTS',liveStateRechecked:false};
  });
  const backendBindings = backend.map(item => {
    const current = currentHash(item.path);
    const matching = backendFound.get(item.path).filter(x => x.sha256 === current);
    return {file:item.path,currentSha256:current,matchesPriorInventory:current===item.sha256,sourceEvidence:matching,result:matching.length?'MATCHED_HISTORICAL_SOURCE_HASH':'NO_HASH_MATCH_IN_SELECTED_RECEIPTS',liveStateRechecked:false};
  });

  const adminPackageFile = 'docs/verification/c03-data-edit-package-2026-10-22/source.json';
  const adminDeliveryFile = 'docs/verification/c03-data-edit-activation-2026-10-22/completion.json';
  const adminPackage = readJson(adminPackageFile);
  const adminDelivery = readJson(adminDeliveryFile);
  const adminSources = compareFiles(adminPackage.web.files,'apps/web/');
  const excelFile = 'docs/verification/c02-excel-web-2026-10-24/verification-accepted.json';
  const excel = readJson(excelFile);
  const importControl = excel.sourceControls.find(x => x.file === 'apps/web/app/admin/languageImport.ts');
  const edgeFile = 'docs/verification/c03-data-edit-activation-2026-10-22/edge-installed.json';
  const edges = readJson(edgeFile);
  const edgeBindings = edges.downloaded.map(item => ({slug:item.slug,recordedVersion:item.identity.version,recordedJwtGate:item.identity.verify_jwt,recordedStatus:item.identity.status,files:compareFiles(item.files),liveStateRechecked:false}));
  const sqlBindings = adminPackage.sql.map(item => ({...item,file:`supabase/candidates/c03-data-edit-transactions/${item.file}`,currentSha256:currentHash(`supabase/candidates/c03-data-edit-transactions/${item.file}`),inActivationReceipt:adminDelivery.candidate.sql.some(x=>x.file===item.file&&x.sha256===item.sha256)}));

  const cityFile = 'docs/verification/b01-city-lookup-cause-2026-11-07/deployment.json';
  const city = readJson(cityFile);
  const cityReadback = readJson('docs/verification/b01-city-lookup-cause-2026-11-07/readback.json');
  const languageFile = 'docs/verification/c02-render-controls-2026-10-23/completion.json';
  const language = readJson(languageFile);
  const appPreflightFile = 'docs/verification/b01-feed-startup146-build-2026-11-17/preflight.json';
  const appBuildFile = 'docs/verification/b01-feed-startup146-build-2026-11-17/build-02.json';
  const preflight = readJson(appPreflightFile);
  const build = readJson(appBuildFile);
  const report = {
    format:'kurdlove.c04-existing-delivery-binding.v1',
    recordedAt:new Date().toISOString(),taskIds:['C04'],
    result:'HISTORICAL_DELIVERY_BINDINGS_RECONCILED_NOT_FINAL_CANDIDATE_ACCEPTANCE',
    migrations:{count:migrationBindings.length,hashMatched:migrationBindings.filter(x=>x.sourceEvidence.length).length,changedSinceInventory:migrationBindings.filter(x=>!x.matchesPriorInventory),bindings:migrationBindings,meaning:'Exact source hash association only. A source manifest is not by itself proof of activation; each referenced receipt retains its own status and acceptance limits. No current database migration history was queried.'},
    backendSources:{count:backendBindings.length,hashMatched:backendBindings.filter(x=>x.sourceEvidence.length).length,changedSinceInventory:backendBindings.filter(x=>!x.matchesPriorInventory),bindings:backendBindings,meaning:'The 17 backend paths from the bounded source inventory are associated with unchanged historical source evidence. Deployment/readback and tested-flow claims must use the named receipts, not a source-manifest match alone. Unchanged files outside this inventory were not rescanned.'},
    admin:{sourceReceipt:adminPackageFile,activationReceipt:adminDeliveryFile,recordedDeploymentId:adminDelivery.hosting.deploymentId,recordedAt:adminDelivery.at,origin:adminDelivery.origin,archiveSha256:adminDelivery.candidate.adminArchive.sha256,listed:adminSources.length,matching:adminSources.filter(x=>x.match).length,sources:adminSources,knownDifferences:{generatedSnapshots:'Four generated language/plan files are newer locally. They must be intentionally frozen with the final candidate, not mistaken for already hosted contents.',languageImport:{evidence:excelFile,status:excel.status,sourceSha256:importControl.sha256,matchesCurrent:currentHash(importControl.file)===importControl.sha256,hostedByOlderPackage:false,retestExcelRequested:false},nextConfig:{recordedRootSha256:adminPackage.web.rootConfigSha256,matchesCurrent:currentHash('apps/web/next.config.mjs')===adminPackage.web.rootConfigSha256,derivation:adminPackage.web.configDerivation}},liveStateRechecked:false},
    c03Backend:{evidence:edgeFile,projectRef:edges.projectRef,recordedAt:edges.at,functions:edgeBindings,transactionSql:sqlBindings,sqlActivationEvidence:adminDeliveryFile,noReactivationRequested:true},
    city:{evidence:cityFile,worker:city.worker,recordedVersion:city.versionId,recordedSha256:city.workerSha256,currentSha256:currentHash('services/city-lookup/worker.mjs'),bindingsUnchangedAtRecordedReadback:cityReadback.bindingsUnchanged,liveStateRechecked:false},
    languageRuntime:{evidence:languageFile,status:language.status,hostAccepted:language.decision.credentialledRuntimeAccepted,keepSuspended:language.decision.keepSuspended,adminConfigurationSource:'apps/web/app/admin/languageAdminDeployment.ts',adminConfigurationSourceSha256:currentHash('apps/web/app/admin/languageAdminDeployment.ts'),observedConfiguredEndpoint:null,note:'The current source explicitly keeps APPROVED_LANGUAGE_ADMIN_DEPLOYMENT null. Existing host blocker is preserved; candidate source presence does not authorize language activation.'},
    appEnvironment:{evidence:[appPreflightFile,appBuildFile],versionCode:preflight.versionCode,stagingPinned:preflight.stagingPinned&&build.stagingPinned,googleEnabled:preflight.googleEnabled&&build.googleEnabled,sentrySourceUploadDisabled:build.sentryUploadDisabled,cloudBuildStarted:build.cloudBuildStarted,completeFinalFlagMatrixBound:false,meaning:'Only recorded public build booleans are reused. No credentials or environment files were read; final backend/language/payment/production flags are not inferred from stagingPinned.'},
    boundaries:{networkRequests:0,backendCalls:0,appTests:0,productFileWrites:0,gitWrites:0,activation:false,push:false,ciStarted:false,newUserJourneysApproved:[],milestoneAchieved:false},
    evidenceFiles:[...evidenceRead].map(([file,sha256])=>({file,sha256})),
    noRepeat:'Do not repeat these unchanged source/evidence comparisons as new app tests. Final deployment/configuration identity remains distinct from matching source hashes; any uncovered binding is not by itself a newly proved product defect.'
  };
  fs.writeFileSync(path.join(__dirname,'delivery-binding.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({result:report.result,migrations:{total:report.migrations.count,matched:report.migrations.hashMatched,unmatched:migrationBindings.filter(x=>!x.sourceEvidence.length).map(x=>x.file),changed:report.migrations.changedSinceInventory},backend:{total:backendBindings.length,matched:report.backendSources.hashMatched,unmatched:backendBindings.filter(x=>!x.sourceEvidence.length).map(x=>x.file)},admin:{total:report.admin.listed,matched:report.admin.matching,differences:adminSources.filter(x=>!x.match).map(x=>x.file)},edgeFunctions:edgeBindings.map(x=>({slug:x.slug,matched:x.files.filter(y=>y.match).length,total:x.files.length})),sql:sqlBindings.map(x=>({file:x.file,matches:x.currentSha256===x.sha256,activated:x.inActivationReceipt})),citySourceMatches:report.city.currentSha256===report.city.recordedSha256,evidenceFiles:report.evidenceFiles.length},null,2));
}

if(process.argv[2]==='--self-test')selfTest();
else if(process.argv[2]==='--record')main();
else throw new Error('Use --self-test or --record');
