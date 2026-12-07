// Prepare private metadata from named delivered evidence. No network or database writes.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const base = loadSource('packages/shared/src/integrationAssurance.ts');
const api = loadSource('packages/shared/src/integrationAccounts.ts', { globals: { URL, Date }, imports: { './integrationAssurance': base } });
const target = { projectRef: 'jajzwkfwuoxkvisvznet', environment: 'staging' };
const output = path.resolve('tmp/c01-account-register-20261117/inventory.private.json');
const reportPath = 'docs/verification/c01-account-register-2026-11-17/inventory-current.json';
const sources = {
  identities: 'docs/verification/c01-account-handover-2026-10-12/supabase-expo-account-facts.json',
  providers: 'docs/verification/c01-account-handover-2026-10-12/provider-account-facts.json',
  google: 'docs/verification/c01-account-handover-2026-10-12/firebase-signing-facts.json',
  quotas: 'docs/verification/c05-google-revenuecat-quotas-2026-10-24/completion.json',
  cloudflare: 'docs/verification/c01-cloudflare-session-2026-11-17/completion.json',
  github: 'docs/verification/c04-candidate146-github-2026-11-17/completion.json',
  mail: 'docs/verification/c01-supabase-auth-config-2026-11-17/completion.json',
  render: 'docs/verification/c02-render-controls-2026-10-23/completion.json',
  operationalOwner: 'docs/verification/c01-account-register-2026-11-17/operational-owner-confirmation.json',
};
const facts = Object.fromEntries(Object.entries(sources).map(([key,file])=>[key,JSON.parse(fs.readFileSync(file,'utf8'))]));
assert.equal(facts.identities.supabase.projects.find(p=>p.ref===target.projectRef)?.name,'kurdlove-staging');
assert.equal(facts.mail.project.ref,target.projectRef);
assert.equal(facts.quotas.googleFirebase.account,facts.google.firebase.ownerAccount);
assert.equal(facts.providers.cloudflare.providerMemberAccount,facts.cloudflare.authorization.account);
assert.equal(facts.render.serviceReadback.state,'Suspended by you');
assert.equal(facts.operationalOwner.format,'kurdlove.c01-operational-owner-confirmation.v1');
assert.equal(facts.operationalOwner.operationalOwner,'Lallo Darsim');
assert.deepEqual(facts.operationalOwner.providers,['supabase','cloudflare','expo']);
const confirmedOwnerProviders = new Set(facts.operationalOwner.providers);
const previous = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output,'utf8')) : null;
if (previous) { assert.equal(previous.format,'kurdlove.c01-private-account-candidates.v1'); assert.deepEqual(previous.target,target); }
const ids = new Map((previous?.entries || []).map(entry=>[entry.key,entry.record.id]));
const entries = [];
const link = (kind,url) => ({kind,url});
function add(key,provider,name,sourceKey,verifiedOn,fields = {}, limitations = []) {
  const record = JSON.parse(JSON.stringify(api.blankIntegrationAccount(ids.get(key) || crypto.randomUUID())));
  Object.assign(record,{provider,name,evidencePath:sourceKey?sources[sourceKey]:null,verifiedOn},fields);
  const sourceReferences = sourceKey ? [sources[sourceKey]] : [];
  if (confirmedOwnerProviders.has(provider)) {
    record.ownerName = facts.operationalOwner.operationalOwner;
    sourceReferences.push(sources.operationalOwner);
  }
  api.readIntegrationAccount(record,target);
  entries.push({key,record,sourceReferences,limitations});
}
add('supabase-staging','supabase','Supabase staging','identities','2026-10-12',{
  status:'configured',project:'KurdLove Production / kurdlove-staging',accountEmail:facts.identities.supabase.providerOwnerAccount,
  role:facts.identities.supabase.providerRole,purpose:'Staging authentication, database and storage.',
  links:[link('project',facts.mail.project.url),link('api',`https://${target.projectRef}.supabase.co`),link('callback',`https://${target.projectRef}.supabase.co/auth/v1/callback`)]
},['Provider owner is not automatically the operational maintainer. Account identity date is not refreshed by project access.']);
add('cloudflare','cloudflare','Cloudflare hosting','cloudflare','2026-11-17',{
  status:'configured',project:facts.cloudflare.observations.authenticatedAccountId,accountEmail:facts.cloudflare.authorization.account,
  loginMethod:'google',purpose:'KurdLove admin hosting and existing staging city/language workers.',
  links:[link('portal','https://dash.cloudflare.com/'+facts.cloudflare.observations.authenticatedAccountId),link('public','https://kurdlove-admin-staging.pages.dev/admin/')]
},['Role was observed separately on 2026-10-12; authorization lifetime remains unconfirmed. Operational owner is separately confirmed, not a provider-role change.']);
add('expo','expo','Expo / EAS KurdLove','identities','2026-10-12',{
  status:'configured',project:facts.identities.expo.projectFullName,accountEmail:facts.identities.expo.accountEmail,
  username:facts.identities.expo.authenticatedActor,purpose:'Native builds, project identity and internal distribution.',
  links:[link('project',facts.providers.expo.requestedProjectUrl),link('project',facts.providers.expo.requestedProjectUrl+'/builds')]
},['Project ID: '+facts.identities.expo.projectId,'CLI identity proof does not establish current browser login or session expiry.']);
add('github','github','GitHub source repository','github','2026-11-17',{
  status:'configured',project:facts.github.remote.repository,purpose:'Private source repository and candidate CI.',
  links:[link('project','https://github.com/'+facts.github.remote.repository)]
},['Repository owner name is not proof of the current login email or login username. No push or CI is authorized by this metadata.']);
for (const provider of ['google','firebase']) add(provider,provider,provider==='google'?'Google Cloud KurdLove':'Firebase KurdLove','google','2026-10-12',{
  status:'configured',project:facts.google.firebase.localProjectId,accountEmail:facts.google.firebase.ownerAccount,
  role:facts.google.firebase.ownerRole,purpose:provider==='google'?'Google sign-in project and OAuth configuration.':'Firebase project and Android push configuration.',
  links:[link('project',provider==='google'?'https://console.cloud.google.com/apis/credentials?project=kurdlove':'https://console.firebase.google.com/project/kurdlove')]
},['The project owner identity is known; OAuth/FCM candidate acceptance is separate.']);
add('firebase-service-account','firebase','Firebase service account','google','2026-10-12',{
  status:'configured',project:facts.google.firebase.localProjectId,accountEmail:facts.google.firebase.serviceAccount.email,
  username:facts.google.firebase.serviceAccount.name,loginMethod:'service_account',purpose:'Existing Firebase service identity; installed EAS binding not inferred.',
  links:[link('project','https://console.cloud.google.com/iam-admin/serviceaccounts?project=kurdlove')]
},['Service identity, not a human login. No private key copied; operational use and lifetime not established.']);
add('sentry','sentry','Sentry KurdLove EU','providers','2026-10-12',{
  status:'configured',project:facts.providers.sentry.organization,accountEmail:facts.providers.sentry.providerOwnerAccount,
  role:facts.providers.sentry.providerRole,purpose:'EU app/admin crash reporting and build source maps.',links:[link('portal','https://kurdlove.sentry.io/')]
},['Build key is not included; key expiry and operational responsibility are separate.']);
add('revenuecat','revenuecat','RevenueCat Test Store','quotas','2026-10-24',{
  status:'configured',project:facts.quotas.revenueCat.projectName+' / '+facts.quotas.revenueCat.projectId,
  accountEmail:facts.quotas.revenueCat.account,role:facts.quotas.revenueCat.role,purpose:'Test Store and sandbox configuration only; real store activation is not accepted.',
  links:[link('project',facts.quotas.revenueCat.overviewUrl),link('portal',facts.quotas.revenueCat.accountUrl)]
},['Billing period is not a credential expiry date. No payment method or purchase is added.']);
add('mail','email','Supabase default staging mail','mail',null,{
  status:'configured',project:'kurdlove-staging',purpose:'Default Supabase mail mode observed 2026-11-17; custom SMTP and sender identity not configured.',
  links:[link('project',facts.mail.sources.find(url=>url.endsWith('/auth/smtp')))]
},['Do not substitute support, test-user or admin email for an unconfirmed sender account. No email may be sent.']);
add('render','render','Render language host candidate','render',null,{
  status:'suspended',project:facts.render.serviceReadback.serviceId,purpose:'Suspended candidate; not accepted for the language service.',
  links:[link('project','https://dashboard.render.com/web/'+facts.render.serviceReadback.serviceId+'/settings')]
},['Suspension observed 2026-10-23; provider login identity is not established by that observation.']);
for (const [key,provider,name,purpose,url] of [
  ['apple','apple','Apple Developer','Apple developer and sign-in ownership remain unconfirmed.','https://developer.apple.com/account/'],
  ['appstore','appstore','App Store Connect','Store account is separate from developer and app admin accounts.','https://appstoreconnect.apple.com/'],
  ['play','play','Google Play Console','Store account and signing ownership are not inferred from Firebase.','https://play.google.com/console/'],
  ['translation','translation','Translation provider selection','Evaluated providers are not an active member-content integration.',null],
  ['maps','maps','Map and city dependencies','OpenStreetMap attribution is not evidence of a separate paid map account.','https://www.openstreetmap.org/copyright'],
  ['drive','drive','Encrypted backup destination','Backup storage identity must be bound to existing C05 evidence; not member runtime storage.','https://drive.google.com/'],
  ['microsoft','microsoft','Microsoft / Excel translation tooling','Spreadsheet tooling is separate from an Azure runtime integration.','https://account.microsoft.com/'],
  ['font','font','Sorani font source','Font source and redistribution permission are separate facts.','https://www.kurdfonts.com/font-info/407']
]) add(key,provider,name,null,null,{purpose,links:url?[link(provider==='maps'||provider==='font'?'docs':'portal',url)]:[]},['Catalog/reference only. Account identity, current binding and applicable status require existing evidence or narrowly scoped verification.']);
assert.equal(new Set(entries.map(entry=>entry.key)).size,entries.length);
assert.deepEqual([...new Set(entries.map(entry=>entry.record.provider))].sort(),Object.keys(api.accountProviders).sort());
assert.ok(entries.every(entry=>entry.record.ownerName===(confirmedOwnerProviders.has(entry.record.provider)?facts.operationalOwner.operationalOwner:null)
  && entry.record.secretStoreRef===null && entry.record.expiresOn===null));
const production = facts.identities.supabase.projects.find(project=>project.name==='kurdlove-production');
const inventory = {format:'kurdlove.c01-private-account-candidates.v1',preparedOn:'2026-11-17',target,
  mode:'PREPARATION_ONLY_NO_IMPORT',entries,productionReference:{project:production.name,projectRef:production.ref,
    source:sources.identities,boundary:'Not imported to staging, queried or changed. Requires its own environment binding.'}};
const report = {task:'C01',relatedTask:'H02',date:'2026-11-17',result:'DATED_ACCOUNT_CANDIDATES_PREPARED_NOT_IMPORTED',
  candidateCount:entries.length,providersCovered:Object.keys(api.accountProviders).length,
  recordsWithDatedEmail:entries.filter(entry=>entry.record.accountEmail).length,
  recordsWithConfirmedOperationalOwner:entries.filter(entry=>entry.record.ownerName).length,
  supersedesPreparationOnly:'docs/verification/c01-account-register-2026-11-17/inventory-preparation.json',
  sourceFiles:Object.values(sources).map(file=>({path:file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')})),
  rows:entries.map(({key,record,sourceReferences,limitations})=>({key,provider:record.provider,status:record.status,
    hasDatedEmail:!!record.accountEmail,hasConfirmedOperationalOwner:!!record.ownerName,
    identityDate:record.verifiedOn,linkCount:record.links.length,sourceReferences,limitations})),
  checks:{allRecordsPassExistingContract:true,allProviderCategoriesCovered:true,duplicateKeys:false,
    guessedEmails:false,guessedExpiryDates:false,operationalOwnersInvented:false,secretValuesIncluded:false,
    productionRowsMixedIntoStaging:false,providerRequestsMade:false,appTestsRepeated:false},
  privateOutput:'tmp/c01-account-register-20261117/inventory.private.json',
  boundary:'Private file is ignored and not referenced by app code. This report contains no account email values. Dates remain dates of the original evidence, not today. Missing fields are not declared verified.'};
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(inventory,null,2)+'\n');
fs.mkdirSync(path.dirname(reportPath),{recursive:true});fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({candidateCount:entries.length,providersCovered:report.providersCovered,recordsWithDatedEmail:report.recordsWithDatedEmail,
  recordsWithConfirmedOperationalOwner:report.recordsWithConfirmedOperationalOwner,imported:0}));
