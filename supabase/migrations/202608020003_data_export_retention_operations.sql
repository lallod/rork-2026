create table if not exists public.data_export_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(user_id) on delete set null,
  subject_hash text not null,
  status text not null default 'processing' check (status in ('processing', 'completed', 'failed')),
  export_format text not null default 'json' check (export_format = 'json'),
  schema_version integer not null default 1 check (schema_version > 0),
  delivery_method text not null default 'direct_download' check (delivery_method = 'direct_download'),
  requested_at timestamptz not null default now(),
  completed_at timestamptz,
  error_code text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists data_export_requests_user_requested_idx
  on public.data_export_requests(user_id, requested_at desc);
create index if not exists data_export_requests_status_requested_idx
  on public.data_export_requests(status, requested_at desc);

create table if not exists public.data_retention_policies (
  id uuid primary key default gen_random_uuid(),
  policy_key text not null unique,
  category text not null,
  data_classes text[] not null default '{}',
  trigger_event text not null,
  retention_days integer check (retention_days is null or retention_days >= 0),
  retention_rule text not null,
  disposition text not null check (disposition in ('delete', 'anonymize', 'review')),
  legal_basis text,
  status text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  requires_legal_review boolean not null default true,
  legal_reviewed_at timestamptz,
  legal_reviewed_by uuid references public.profiles(user_id) on delete set null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'active' or requires_legal_review = false),
  check (requires_legal_review or legal_reviewed_at is not null)
);

create table if not exists public.operations_heartbeats (
  operation_key text primary key,
  last_started_at timestamptz,
  last_succeeded_at timestamptz,
  last_failed_at timestamptz,
  last_summary jsonb not null default '{}'::jsonb,
  last_error_code text,
  updated_at timestamptz not null default now()
);

alter table public.data_export_requests enable row level security;
alter table public.data_retention_policies enable row level security;
alter table public.operations_heartbeats enable row level security;

drop policy if exists "data_export_requests_read_own_or_admin" on public.data_export_requests;
create policy "data_export_requests_read_own_or_admin" on public.data_export_requests
for select to authenticated
using (user_id = auth.uid() or public.is_admin());

drop policy if exists "data_retention_policies_read_authenticated" on public.data_retention_policies;
create policy "data_retention_policies_read_authenticated" on public.data_retention_policies
for select to authenticated
using (status = 'active' or public.is_admin());

drop policy if exists "operations_heartbeats_read_admin" on public.operations_heartbeats;
create policy "operations_heartbeats_read_admin" on public.operations_heartbeats
for select to authenticated
using (public.is_admin());

insert into public.data_retention_policies(
  policy_key, category, data_classes, trigger_event, retention_days,
  retention_rule, disposition, legal_basis, status, requires_legal_review, description
) values
  ('account-deletion-grace', 'Account', array['profile', 'community content', 'dating activity', 'messages'], 'Account deletion requested', 30, 'Hide immediately; hard-delete after the 30-day processing window unless a documented legal hold applies.', 'delete', 'User request and storage limitation', 'draft', true, 'Operational draft matching the current deletion queue. Legal review is required before publication.'),
  ('owned-media-deletion', 'Media', array['profile photos', 'post media', 'story media', 'message attachments'], 'Account deletion becomes due', 30, 'Remove storage objects owned by the account when the account deletion worker completes.', 'delete', 'User request and storage limitation', 'draft', true, 'Operational draft. Shared-content and evidence exceptions require legal review.'),
  ('deletion-audit', 'Audit', array['subject hash', 'timestamps', 'worker outcome'], 'Account hard-deleted', null, 'Retain an anonymized operational proof only while needed for accountability; review on a documented schedule.', 'review', 'Accountability and dispute handling', 'draft', true, 'No email, name, raw user id, or content should remain in this audit record.'),
  ('safety-evidence', 'Safety', array['reports', 'moderation actions', 'fraud signals'], 'Case resolved', 730, 'Review after 24 months and delete or anonymize unless an active dispute, safety need, or legal hold is documented.', 'review', 'Safety and legitimate interests', 'draft', true, 'Provisional duration only; legal review and a documented exception process are required.'),
  ('billing-records', 'Billing', array['payment transactions', 'receipts', 'entitlements'], 'Transaction completed', null, 'Retain only for the applicable statutory accounting, tax, refund, and dispute period, then delete or anonymize.', 'review', 'Legal obligation and contract', 'draft', true, 'The exact duration varies by record and jurisdiction and must be approved before launch.'),
  ('legal-consent-evidence', 'Consent', array['policy version', 'checksum', 'acceptance evidence'], 'Consent or policy acceptance recorded', null, 'Retain while necessary to demonstrate the applicable policy acceptance, then anonymize or delete.', 'review', 'Accountability and legal claims', 'draft', true, 'Exact duration and evidence fields require legal review.')
on conflict (policy_key) do update set
  category = excluded.category,
  data_classes = excluded.data_classes,
  trigger_event = excluded.trigger_event,
  retention_days = excluded.retention_days,
  retention_rule = excluded.retention_rule,
  disposition = excluded.disposition,
  legal_basis = excluded.legal_basis,
  description = excluded.description,
  updated_at = now()
where public.data_retention_policies.status = 'draft';

create or replace function public.export_my_data()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  export_id uuid;
  profile_row public.profiles%rowtype;
  export_payload jsonb;
begin
  if current_user_id is null then
    raise exception 'Authentication is required';
  end if;

  select * into profile_row
  from public.profiles
  where user_id = current_user_id
    and deleted_at is null
    and status <> 'deleted';

  if not found or coalesce(profile_row.is_synthetic_user, false) then
    raise exception 'An active member account is required';
  end if;

  if exists (
    select 1 from public.data_export_requests
    where user_id = current_user_id
      and requested_at > now() - interval '15 minutes'
  ) then
    raise exception 'Please wait 15 minutes before creating another export';
  end if;

  insert into public.data_export_requests(user_id, subject_hash, metadata)
  values (
    current_user_id,
    encode(extensions.digest(current_user_id::text, 'sha256'), 'hex'),
    jsonb_build_object('source', 'self_service_rpc')
  )
  returning id into export_id;

  export_payload := jsonb_build_object(
    'format', 'KurdLove personal data export',
    'schemaVersion', 1,
    'exportId', export_id,
    'generatedAt', now(),
    'account', (to_jsonb(profile_row)
      - 'role' - 'suspended_at' - 'is_synthetic_user' - 'synthetic_source'
      - 'created_by_admin_id' - 'created_from_admin_tool' - 'synthetic_batch_id' - 'synthetic_metadata'),
    'profile', jsonb_build_object(
      'locations', coalesce((select jsonb_agg(to_jsonb(x)) from public.user_locations x where x.user_id = current_user_id), '[]'::jsonb),
      'culture', coalesce((select jsonb_agg(to_jsonb(x)) from public.kurdish_culture_info x where x.user_id = current_user_id), '[]'::jsonb),
      'datingPreferences', coalesce((select jsonb_agg(to_jsonb(x)) from public.dating_preferences x where x.user_id = current_user_id), '[]'::jsonb),
      'settings', coalesce((select jsonb_agg(to_jsonb(x)) from public.user_settings x where x.user_id = current_user_id), '[]'::jsonb),
      'photos', coalesce((select jsonb_agg(to_jsonb(x) - 'reviewed_by' - 'rejection_reason') from public.profile_photos x where x.user_id = current_user_id), '[]'::jsonb),
      'verification', coalesce((select jsonb_agg(to_jsonb(x) - 'reviewed_by' - 'rejection_reason') from public.profile_verifications x where x.user_id = current_user_id), '[]'::jsonb),
      'mediaAssets', coalesce((select jsonb_agg(to_jsonb(x)) from public.media_assets x where x.owner_id = current_user_id), '[]'::jsonb)
    ),
    'privacyAndSafety', jsonb_build_object(
      'blocksCreated', coalesce((select jsonb_agg(to_jsonb(x)) from public.blocks x where x.blocker_id = current_user_id), '[]'::jsonb),
      'reportsSubmitted', coalesce((select jsonb_agg(to_jsonb(x) - 'resolution_note' - 'resolved_by' - 'target_snapshot') from public.reports x where x.reporter_id = current_user_id), '[]'::jsonb),
      'profilesHidden', coalesce((select jsonb_agg(to_jsonb(x)) from public.profile_hides x where x.viewer_id = current_user_id), '[]'::jsonb),
      'postsHidden', coalesce((select jsonb_agg(to_jsonb(x)) from public.post_hides x where x.user_id = current_user_id), '[]'::jsonb)
    ),
    'community', jsonb_build_object(
      'posts', coalesce((select jsonb_agg(to_jsonb(x)) from public.posts x where x.author_id = current_user_id), '[]'::jsonb),
      'postMedia', coalesce((select jsonb_agg(to_jsonb(pm)) from public.post_media pm join public.posts p on p.id = pm.post_id where p.author_id = current_user_id), '[]'::jsonb),
      'comments', coalesce((select jsonb_agg(to_jsonb(x)) from public.post_comments x where x.author_id = current_user_id), '[]'::jsonb),
      'postReactions', coalesce((select jsonb_agg(to_jsonb(x)) from public.post_reactions x where x.user_id = current_user_id), '[]'::jsonb),
      'commentReactions', coalesce((select jsonb_agg(to_jsonb(x)) from public.post_comment_reactions x where x.user_id = current_user_id), '[]'::jsonb),
      'stories', coalesce((select jsonb_agg(to_jsonb(x)) from public.stories x where x.author_id = current_user_id), '[]'::jsonb),
      'storyViews', coalesce((select jsonb_agg(to_jsonb(x)) from public.story_views x where x.viewer_id = current_user_id), '[]'::jsonb),
      'storyReactions', coalesce((select jsonb_agg(to_jsonb(x)) from public.story_reactions x where x.user_id = current_user_id), '[]'::jsonb),
      'savedItems', coalesce((select jsonb_agg(to_jsonb(x)) from public.saved_items x where x.user_id = current_user_id), '[]'::jsonb)
    ),
    'dating', jsonb_build_object(
      'actions', coalesce((select jsonb_agg(to_jsonb(x)) from public.dating_actions x where x.actor_id = current_user_id), '[]'::jsonb),
      'actionEvents', coalesce((select jsonb_agg(to_jsonb(x)) from public.dating_action_events x where x.actor_id = current_user_id), '[]'::jsonb),
      'matches', coalesce((select jsonb_agg(to_jsonb(x)) from public.matches x where x.user_a_id = current_user_id or x.user_b_id = current_user_id), '[]'::jsonb)
    ),
    'messages', jsonb_build_object(
      'conversationMemberships', coalesce((select jsonb_agg(to_jsonb(x)) from public.conversation_members x where x.user_id = current_user_id), '[]'::jsonb),
      'sentMessages', coalesce((select jsonb_agg(to_jsonb(x)) from public.messages x where x.sender_id = current_user_id), '[]'::jsonb),
      'sentAttachments', coalesce((select jsonb_agg(to_jsonb(a)) from public.message_attachments a join public.messages m on m.id = a.message_id where m.sender_id = current_user_id), '[]'::jsonb),
      'readReceipts', coalesce((select jsonb_agg(to_jsonb(x)) from public.message_read_receipts x where x.user_id = current_user_id), '[]'::jsonb),
      'messageRequests', coalesce((select jsonb_agg(to_jsonb(x)) from public.message_requests x where x.sender_id = current_user_id or x.receiver_id = current_user_id), '[]'::jsonb)
    ),
    'services', jsonb_build_object(
      'providerProfiles', coalesce((select jsonb_agg(to_jsonb(x)) from public.service_providers x where x.owner_id = current_user_id), '[]'::jsonb),
      'services', coalesce((select jsonb_agg(to_jsonb(s)) from public.services s join public.service_providers p on p.id = s.provider_id where p.owner_id = current_user_id), '[]'::jsonb),
      'offerings', coalesce((select jsonb_agg(to_jsonb(o)) from public.service_offerings o join public.service_providers p on p.id = o.provider_id where p.owner_id = current_user_id), '[]'::jsonb),
      'listings', coalesce((select jsonb_agg(to_jsonb(l)) from public.service_listings l join public.service_providers p on p.id = l.provider_id where p.owner_id = current_user_id), '[]'::jsonb),
      'reviewsWritten', coalesce((select jsonb_agg(to_jsonb(x)) from public.service_reviews x where x.reviewer_id = current_user_id), '[]'::jsonb),
      'contactsSent', coalesce((select jsonb_agg(to_jsonb(x)) from public.service_contacts x where x.requester_id = current_user_id), '[]'::jsonb)
    ),
    'eventsAndQuestions', jsonb_build_object(
      'eventsOrganized', coalesce((select jsonb_agg(to_jsonb(x)) from public.events x where x.organizer_id = current_user_id), '[]'::jsonb),
      'eventRsvps', coalesce((select jsonb_agg(to_jsonb(x)) from public.event_rsvps x where x.user_id = current_user_id), '[]'::jsonb),
      'questions', coalesce((select jsonb_agg(to_jsonb(x)) from public.questions x where x.author_id = current_user_id), '[]'::jsonb),
      'answers', coalesce((select jsonb_agg(to_jsonb(x)) from public.answers x where x.author_id = current_user_id), '[]'::jsonb),
      'answerReactions', coalesce((select jsonb_agg(to_jsonb(x)) from public.answer_reactions x where x.user_id = current_user_id), '[]'::jsonb)
    ),
    'accountActivity', jsonb_build_object(
      'notifications', coalesce((select jsonb_agg(to_jsonb(x)) from public.notifications x where x.user_id = current_user_id), '[]'::jsonb),
      'onboardingEvents', coalesce((select jsonb_agg(to_jsonb(x)) from public.onboarding_events x where x.user_id = current_user_id), '[]'::jsonb),
      'follows', coalesce((select jsonb_agg(to_jsonb(x)) from public.profile_follows x where x.follower_id = current_user_id or x.followed_id = current_user_id), '[]'::jsonb),
      'connections', coalesce((select jsonb_agg(to_jsonb(x)) from public.profile_connections x where x.requester_id = current_user_id or x.receiver_id = current_user_id), '[]'::jsonb)
    ),
    'billingAndLegal', jsonb_build_object(
      'membership', coalesce((select jsonb_agg(to_jsonb(x)) from public.memberships x where x.user_id = current_user_id), '[]'::jsonb),
      'entitlements', coalesce((select jsonb_agg(to_jsonb(x)) from public.subscription_entitlements x where x.user_id = current_user_id), '[]'::jsonb),
      'transactions', coalesce((select jsonb_agg(to_jsonb(x)) from public.payment_transactions x where x.user_id = current_user_id), '[]'::jsonb),
      'receipts', coalesce((select jsonb_agg(to_jsonb(x)) from public.payment_receipts x where x.user_id = current_user_id), '[]'::jsonb),
      'legalConsents', coalesce((select jsonb_agg(to_jsonb(x) - 'evidence') from public.user_legal_consents x where x.user_id = current_user_id), '[]'::jsonb),
      'deletionRequest', coalesce((select jsonb_agg(jsonb_build_object('status', x.status, 'requestedAt', x.requested_at, 'scheduledFor', x.scheduled_for, 'completedAt', x.completed_at)) from public.account_deletion_requests x where x.user_id = current_user_id), '[]'::jsonb)
    )
  );

  update public.data_export_requests
  set status = 'completed', completed_at = now(), updated_at = now()
  where id = export_id;

  return export_payload;
end;
$$;

create or replace function public.service_record_operation_heartbeat(
  target_operation_key text,
  stage text,
  summary jsonb default '{}'::jsonb,
  error_code text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role is required';
  end if;
  if target_operation_key !~ '^[a-z0-9_-]{3,80}$' then
    raise exception 'Invalid operation key';
  end if;
  if stage not in ('started', 'succeeded', 'failed') then
    raise exception 'Invalid heartbeat stage';
  end if;

  insert into public.operations_heartbeats(
    operation_key, last_started_at, last_succeeded_at, last_failed_at,
    last_summary, last_error_code, updated_at
  ) values (
    target_operation_key,
    case when stage = 'started' then now() end,
    case when stage = 'succeeded' then now() end,
    case when stage = 'failed' then now() end,
    coalesce(summary, '{}'::jsonb),
    case when stage = 'failed' then left(nullif(error_code, ''), 120) end,
    now()
  )
  on conflict (operation_key) do update set
    last_started_at = case when stage = 'started' then now() else public.operations_heartbeats.last_started_at end,
    last_succeeded_at = case when stage = 'succeeded' then now() else public.operations_heartbeats.last_succeeded_at end,
    last_failed_at = case when stage = 'failed' then now() else public.operations_heartbeats.last_failed_at end,
    last_summary = coalesce(summary, '{}'::jsonb),
    last_error_code = case when stage = 'failed' then left(nullif(error_code, ''), 120) else null end,
    updated_at = now();
end;
$$;

create or replace function public.admin_data_governance_overview()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  heartbeat public.operations_heartbeats%rowtype;
  deletion_counts jsonb;
  export_counts jsonb;
  retention_counts jsonb;
  due_count integer;
  stale_count integer;
  failed_count integer;
begin
  if not public.is_admin() then
    raise exception 'Admin access is required';
  end if;

  select * into heartbeat from public.operations_heartbeats where operation_key = 'account_deletion_worker';

  select
    count(*) filter (where status in ('requested', 'failed') and scheduled_for <= now()),
    count(*) filter (where status = 'processing' and updated_at < now() - interval '30 minutes'),
    count(*) filter (where status = 'failed'),
    jsonb_build_object(
      'requested', count(*) filter (where status = 'requested'),
      'due', count(*) filter (where status in ('requested', 'failed') and scheduled_for <= now()),
      'processing', count(*) filter (where status = 'processing'),
      'staleProcessing', count(*) filter (where status = 'processing' and updated_at < now() - interval '30 minutes'),
      'failed', count(*) filter (where status = 'failed'),
      'legalHold', count(*) filter (where status = 'legal_hold'),
      'completed30Days', count(*) filter (where status = 'completed' and completed_at >= now() - interval '30 days'),
      'oldestDueAt', min(scheduled_for) filter (where status in ('requested', 'failed') and scheduled_for <= now()),
      'lastCompletedAt', max(completed_at) filter (where status = 'completed')
    )
  into due_count, stale_count, failed_count, deletion_counts
  from public.account_deletion_requests;

  select jsonb_build_object(
    'completed24Hours', count(*) filter (where status = 'completed' and completed_at >= now() - interval '24 hours'),
    'failed24Hours', count(*) filter (where status = 'failed' and requested_at >= now() - interval '24 hours'),
    'lastCompletedAt', max(completed_at) filter (where status = 'completed')
  ) into export_counts
  from public.data_export_requests;

  select jsonb_build_object(
    'draft', count(*) filter (where status = 'draft'),
    'active', count(*) filter (where status = 'active'),
    'requiringLegalReview', count(*) filter (where requires_legal_review)
  ) into retention_counts
  from public.data_retention_policies;

  return jsonb_build_object(
    'generatedAt', now(),
    'worker', jsonb_build_object(
      'status', case
        when heartbeat.operation_key is null then 'never_run'
        when stale_count > 0 or due_count > 0 or failed_count > 0 then 'attention'
        when heartbeat.last_failed_at is not null and (heartbeat.last_succeeded_at is null or heartbeat.last_failed_at > heartbeat.last_succeeded_at) then 'failed'
        else 'healthy'
      end,
      'lastStartedAt', heartbeat.last_started_at,
      'lastSucceededAt', heartbeat.last_succeeded_at,
      'lastFailedAt', heartbeat.last_failed_at,
      'lastSummary', coalesce(heartbeat.last_summary, '{}'::jsonb),
      'lastErrorCode', heartbeat.last_error_code
    ),
    'deletions', deletion_counts,
    'exports', export_counts,
    'retention', retention_counts
  );
end;
$$;

revoke all on public.data_export_requests from anon, authenticated;
revoke all on public.data_retention_policies from anon, authenticated;
revoke all on public.operations_heartbeats from anon, authenticated;
grant select on public.data_export_requests to authenticated;
grant select on public.data_retention_policies to authenticated;
grant select on public.operations_heartbeats to authenticated;
grant all on public.data_export_requests, public.data_retention_policies, public.operations_heartbeats to service_role;

revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;
revoke all on function public.service_record_operation_heartbeat(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.service_record_operation_heartbeat(text, text, jsonb, text) to service_role;
revoke all on function public.admin_data_governance_overview() from public, anon;
grant execute on function public.admin_data_governance_overview() to authenticated;

comment on table public.data_retention_policies is 'Operational retention register. Draft rows are not approved legal policy.';
comment on function public.export_my_data() is 'Returns a rate-limited JSON export containing only the authenticated member account data and activity.';
