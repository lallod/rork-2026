const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {baselineFingerprint,migrationNames}=require('./post-audience-stage-preflight.cjs');
const ROOT=path.resolve(__dirname,'..'),REF='jajzwkfwuoxkvisvznet',SLUG='resolve-post-media';
const OUT=path.join(ROOT,'tmp/c04-n118-stage-20261128');
const EVIDENCE=path.join(ROOT,'docs/verification/c04-emulator-full-test-2026-11-24/n118-local-20261128');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
function prepare(){
 assert(!fs.existsSync(OUT),'Preserve the prepared package');
 const baseline=JSON.parse(fs.readFileSync(path.join(EVIDENCE,'stage-preflight.json')));
 assert.equal(baseline.project,REF);assert.equal(baseline.readOnly,'on');
 assert.equal(baseline.privateBucketConfirmed,true);assert.equal(baseline.migrationAlreadyRecorded,false);
 assert.deepEqual(baseline.legacy,[],'Legacy rows require explicit compatibility review');
 assert.equal(baselineFingerprint(baseline),baseline.baselineFingerprint);
 const edgeBaseline=JSON.parse(fs.readFileSync(path.join(ROOT,'tmp/n118-function-baseline-20261128.json')));
 assert(!edgeBaseline.some(item=>item.slug===SLUG),'Never overwrite an unrelated existing function');
 const replacements=['guard_post_reaction_visible_target','guard_post_comment_reaction_visible_target','guard_post_comment_visible_target','resolve_beta_message_share'];
 for(const name of migrationNames) assert.equal(baseline.functions.filter(item=>item.proname===name).length,replacements.includes(name)?1:0,name);
 const sources={
  'forward.sql':'supabase/migrations/202611280001_post_audience_access.sql',
  'rollback.sql':'supabase/candidates/n118-post-audience/rollback.sql',
  'supabase/functions/resolve-post-media/index.ts':'supabase/functions/resolve-post-media/index.ts',
  'supabase/functions/resolve-post-media/handler.ts':'supabase/functions/resolve-post-media/handler.ts',
  'supabase/functions/_shared/supabase.ts':'supabase/functions/_shared/supabase.ts',
 };
 fs.mkdirSync(OUT);
 const files=[];
 function save(file,bytes,source=null){const target=path.join(OUT,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes,{flag:'wx'});files.push({file,source,bytes:Buffer.byteLength(bytes),sha256:hash(bytes)});}
 for(const [file,source] of Object.entries(sources))save(file,fs.readFileSync(path.join(ROOT,source)),source);
 save('supabase/config.toml',`project_id = "${REF}"\n[functions.${SLUG}]\nenabled = true\nverify_jwt = true\nentrypoint = "./functions/${SLUG}/index.ts"\n`);
 save('database-baseline.json',JSON.stringify(baseline,null,2)+'\n');
 save('function-baseline.json',JSON.stringify(edgeBaseline,null,2)+'\n');
 const android=JSON.parse(fs.readFileSync(path.join(ROOT,'tmp/c04-n118-153-20261128/signing.json')));
 assert.equal(android.versionCode,153);assert.equal(hash(fs.readFileSync(path.join(ROOT,android.apk))),android.sha256);
 save('android-candidate.json',JSON.stringify(android,null,2)+'\n');
 const manifest={taskIds:['B01','C04','A03','A04'],caseId:'N118',at:new Date().toISOString(),
  status:'PREPARED_NOT_DEPLOYED',projectRef:REF,slug:SLUG,packageDirectory:path.relative(ROOT,OUT).replaceAll('\\','/'),
  files,filesSha256:hash(JSON.stringify(files)),databaseBaselineFingerprint:baseline.baselineFingerprint,
  migrationVersion:'202611280001',replaceFunctions:replacements,newFunctions:migrationNames.filter(name=>!replacements.includes(name)),
  verifyJwt:true,newSecrets:[],newProviders:[],newAccounts:[],productionChanged:false,liveMutation:false,
  activation:'Recheck exact reviewed source and touched baseline; apply only forward.sql in one transaction and record its exact migration source. Deploy only resolve-post-media from this isolated package with JWT validation. Verify authenticated contract and anonymous denial before the data-preserving Android153 install and controlled A/B test.',
  rollback:'Apply only rollback.sql to make the server contract0 and reject new restricted posts. Keep all audience/media/storage/share guards and the protected byte endpoint for existing restricted records. Keep Android152 APK/source available. No restore, mass deletion or weakened access.',
  fixtureScope:{accounts:'Existing ordinary A/B only; original A and sole administrator preserved',
   postsMaximum:4,imagesMaximum:4,commentsMaximum:4,reactionsMaximum:4,ordinaryTestMessagesMaximum:4,
   data:'Clearly labelled N118 test text and controlled nonpersonal JPEG only; exact owned fixture IDs recorded before use',
   relationships:'Temporarily change only the existing A/B follow/block relationship and restore its recorded initial state',
   moderation:'Change status/delete only the named owned N118 fixture posts',
   cleanup:'Remove or soft-delete only exact owned N118 fixtures through existing supported methods; never delete original accounts or existing member content'},
  requiredEvidence:['Actual A/B and anonymous parent/byte checks','Revocation within30seconds and immediate local/background/logout hiding','Exact publication receipt/retry without duplicates and preserved draft on failure','Neutral sharing without copied caption/image','Touched public regression','Source-bound Android153 and observed native cases; EN/light restored'],
  limitations:['Local checks and an APK do not close N118 or M1','Native/live edge runtime acceptance pending','Admin image correction is local source; no admin hosting or MFA change included'],
  authorization:{status:'PENDING_SCOPED_LIVE_APPROVAL',reason:'PLAN preserves separate permission for source upload, concrete test publication/messages and cleanup.'}};
 fs.writeFileSync(path.join(OUT,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
 fs.writeFileSync(path.join(EVIDENCE,'stage-package.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({status:manifest.status,files:files.length,sha256:manifest.filesSha256,liveMutation:false}));
}
if(require.main===module)prepare();
module.exports={ROOT,REF,SLUG,OUT,EVIDENCE,hash};
