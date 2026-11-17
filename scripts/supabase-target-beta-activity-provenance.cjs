#!/usr/bin/env node

const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;
const host = process.env.SUPABASE_TARGET_DB_HOST;

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error('SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref');
}
if (confirmedProjectRef !== projectRef) {
  throw new Error('SUPABASE_TARGET_CONFIRM must exactly match the target project ref');
}
if (!host || !host.endsWith('.pooler.supabase.com')) {
  throw new Error('SUPABASE_TARGET_DB_HOST must be a Supabase pooler host');
}

const databasePassword = new Entry('kurdlove-supabase', projectRef).getPassword();
if (!databasePassword) throw new Error('Supabase database credential was not found');

const client = new Client({
  host,
  port: 5432,
  user: `postgres.${projectRef}`,
  password: databasePassword,
  database: 'postgres',
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20_000,
});

const sql = `
with beta_members as (
  select
    bi.accepted_by as user_id,
    coalesce(nullif(bi.metadata ->> 'tester_id', ''), bi.note, 'unassigned') as tester_id
  from public.beta_invites bi
  where bi.status = 'accepted'
    and bi.accepted_by is not null
),
activity as (
  select 'dating_action'::text as activity_type, da.created_at, bm.tester_id as actor,
         target.tester_id as counterpart,
         false as has_automation_marker
  from public.dating_actions da
  join beta_members bm on bm.user_id = da.actor_id
  left join beta_members target on target.user_id = da.target_id

  union all
  select 'message', m.created_at, bm.tester_id, null,
         m.body ilike '%KurdLove QA write smoke%'
           or m.body ilike '%KurdLove lifecycle smoke%'
           or m.body ilike '%authenticated message from QA-%'
           or m.body ilike '%authenticated reply from QA-%'
  from public.messages m
  join beta_members bm on bm.user_id = m.sender_id
  where m.deleted_at is null

  union all
  select 'post', p.created_at, bm.tester_id, null,
         p.body ilike '%KurdLove QA write smoke%'
           or p.body ilike '%KurdLove lifecycle smoke%'
           or 'qa-write-smoke' = any(coalesce(p.hashtags, '{}'))
  from public.posts p
  join beta_members bm on bm.user_id = p.author_id
  where p.deleted_at is null

  union all
  select 'post_comment', pc.created_at, bm.tester_id, null,
         pc.body ilike '%KurdLove QA write smoke%'
           or pc.body ilike '%KurdLove lifecycle smoke%'
  from public.post_comments pc
  join beta_members bm on bm.user_id = pc.author_id
  where pc.deleted_at is null

  union all
  select 'post_reaction', pr.created_at, bm.tester_id, null, false
  from public.post_reactions pr
  join beta_members bm on bm.user_id = pr.user_id

  union all
  select 'story', s.created_at, bm.tester_id, null,
         coalesce(s.caption, '') ilike '%KurdLove QA write smoke%'
           or coalesce(s.caption, '') ilike '%KurdLove lifecycle smoke%'
  from public.stories s
  join beta_members bm on bm.user_id = s.author_id
  where s.deleted_at is null

  union all
  select 'question', q.created_at, bm.tester_id, null,
         q.title ilike '%KurdLove QA write smoke%'
           or q.title ilike '%KurdLove lifecycle smoke%'
           or q.body ilike '%KurdLove QA write smoke%'
           or q.body ilike '%KurdLove lifecycle smoke%'
  from public.questions q
  join beta_members bm on bm.user_id = q.author_id
  where q.deleted_at is null

  union all
  select 'answer', a.created_at, bm.tester_id, null,
         a.body ilike '%KurdLove QA write smoke%'
           or a.body ilike '%KurdLove lifecycle smoke%'
  from public.answers a
  join beta_members bm on bm.user_id = a.author_id
  where a.deleted_at is null

  union all
  select 'event', e.created_at, bm.tester_id, null,
         e.title ilike '%KurdLove QA write smoke%'
           or e.title ilike '%KurdLove lifecycle smoke%'
           or e.description ilike '%KurdLove QA write smoke%'
           or e.description ilike '%KurdLove lifecycle smoke%'
  from public.events e
  join beta_members bm on bm.user_id = e.organizer_id
  where e.deleted_at is null

  union all
  select 'service_provider', sp.created_at, bm.tester_id, null,
         sp.display_name ilike '%KurdLove QA write smoke%'
           or sp.display_name ilike '%KurdLove lifecycle smoke%'
           or coalesce(sp.bio, '') ilike '%KurdLove QA write smoke%'
           or coalesce(sp.bio, '') ilike '%KurdLove lifecycle smoke%'
  from public.service_providers sp
  join beta_members bm on bm.user_id = sp.owner_id
  where sp.deleted_at is null
)
select
  activity_type,
  actor,
  coalesce(counterpart, '') as counterpart,
  count(*)::integer as row_count,
  count(*) filter (where has_automation_marker)::integer as automation_marker_count,
  min(created_at) as first_created_at,
  max(created_at) as last_created_at
from activity
group by activity_type, actor, counterpart
order by first_created_at, activity_type, actor;
`;

async function main() {
  await client.connect();
  try {
    const result = await client.query(sql);
    const rows = result.rows;
    const markerRows = rows.reduce((sum, row) => sum + Number(row.automation_marker_count || 0), 0);
    const totalRows = rows.reduce((sum, row) => sum + Number(row.row_count || 0), 0);

    console.log(JSON.stringify({
      ok: true,
      projectRef,
      privacy: 'No email addresses, user ids, message bodies, or content bodies are emitted.',
      totalActivityRows: totalRows,
      automationMarkerRows: markerRows,
      groups: rows,
    }, null, 2));
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
