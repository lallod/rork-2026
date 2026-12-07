const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {Client}=require('pg');const {Entry}=require('@napi-rs/keyring');
const {STAGING_REF,STAGING_HOST,packageConnectionOptions}=require('./supabase-stage-chat-package.cjs');
const directory=path.resolve('docs/verification/c04-emulator-full-test-2026-11-24/n118-local-20261128');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const migrationNames=[...fs.readFileSync(path.resolve('supabase/migrations/202611280001_post_audience_access.sql'),'utf8').matchAll(/create or replace function public\.([a-z_]+)/g)].map(match=>match[1]);
async function readStageSnapshot(client){
  const functions=(await client.query(`select p.proname,pg_get_function_identity_arguments(p.oid) arguments,
   pg_get_functiondef(p.oid) definition,p.prosecdef security_definer,p.proconfig settings
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1::text[])
   order by p.proname,arguments`,[[...new Set([...migrationNames,'guard_message_shared_entity_visible',
   'can_view_public_profile','is_real_active_profile','is_admin','has_block_between'])]])).rows;
  const policies=(await client.query(`select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies
   where (schemaname='public' and tablename=any($1::text[])) or (schemaname='storage' and tablename='objects')
   order by schemaname,tablename,policyname`,[['posts','post_media','media_assets','post_comments','post_reactions','post_comment_reactions']])).rows;
  const triggers=(await client.query(`select n.nspname schema,c.relname table_name,t.tgname,pg_get_triggerdef(t.oid) definition
   from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
   where not t.tgisinternal and n.nspname='public' and c.relname=any($1::text[]) order by c.relname,t.tgname`,
   [['posts','post_media','media_assets','post_comments','post_reactions','post_comment_reactions','messages','beta_synthetic_profile_messages']])).rows;
  const legacy=(await client.query(`select p.visibility,count(distinct p.id)::int posts,count(pm.id)::int attachments,
   count(pm.id) filter(where pm.media_url is not null or a.external_url is not null or a.storage_path not like '%/restricted-posts/%')::int legacy_media
   from public.posts p left join public.post_media pm on pm.post_id=p.id and pm.deleted_at is null
    left join public.media_assets a on a.id=pm.media_asset_id
   where p.visibility<>'public' and p.deleted_at is null group by p.visibility order by p.visibility`)).rows;
  const history=(await client.query("select version from supabase_migrations.schema_migrations where version='202611280001'")).rows;
  const bucket=(await client.query("select id,public,file_size_limit,allowed_mime_types from storage.buckets where id='post-media'")).rows;
  return {functions,policies,triggers,legacy,bucket,privateBucketConfirmed:bucket.length===1&&bucket[0].public===false,migrationAlreadyRecorded:history.length>0};
}
const baselineFingerprint=snapshot=>sha(JSON.stringify(Object.fromEntries(['functions','policies','triggers','legacy','bucket','migrationAlreadyRecorded'].map(key=>[key,snapshot[key]]))));
async function main(){
 const env={...process.env,SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,
  SUPABASE_TARGET_DB_CA_FILE:path.resolve('tmp/certificates/supabase-prod-ca-2021.crt')};
 const password=new Entry('kurdlove-supabase',STAGING_REF).getPassword();if(!password)throw Error('Existing staging credential unavailable');
 const client=new Client({...packageConnectionOptions(env),password,application_name:'kurdlove-n118-read-only-preflight'});
 await client.connect();
 try{
  await client.query('begin read only');
  const snapshot=await readStageSnapshot(client);
  const readOnly=(await client.query('show transaction_read_only')).rows[0].transaction_read_only;
  await client.query('rollback');
  fs.mkdirSync(directory,{recursive:true});
  const report={at:new Date().toISOString(),project:STAGING_REF,readOnly,liveMutation:false,
   scope:'Only affected N118 definitions and aggregate legacy restricted-media compatibility. No member data exported.',
   ...snapshot,baselineFingerprint:baselineFingerprint(snapshot)};
  const file=path.join(directory,'stage-preflight.json');fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({file:path.relative(process.cwd(),file),readOnly,functions:snapshot.functions.length,
   policies:snapshot.policies.length,triggers:snapshot.triggers.length,legacy:snapshot.legacy,privateBucketConfirmed:report.privateBucketConfirmed,migrationAlreadyRecorded:report.migrationAlreadyRecorded}));
 }finally{await client.end();}
}
module.exports={readStageSnapshot,baselineFingerprint,migrationNames};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
