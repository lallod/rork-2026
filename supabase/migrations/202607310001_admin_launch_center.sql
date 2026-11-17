create table if not exists public.admin_launch_tasks (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  phase smallint not null check (phase between 1 and 9),
  title text not null,
  description text not null,
  next_action text not null,
  owner text not null check (owner in ('admin', 'codex', 'shared', 'external')),
  priority text not null check (priority in ('critical', 'high', 'medium', 'low')),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'blocked', 'done', 'not_applicable')),
  due_date date,
  notes text not null default '',
  evidence text not null default '',
  sort_order integer not null default 0,
  updated_by uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.admin_launch_tasks enable row level security;

drop policy if exists "admin_launch_tasks_admin_only" on public.admin_launch_tasks;
create policy "admin_launch_tasks_admin_only" on public.admin_launch_tasks
for all using (public.is_admin()) with check (public.is_admin());

drop trigger if exists touch_admin_launch_tasks_updated_at on public.admin_launch_tasks;
create trigger touch_admin_launch_tasks_updated_at
before update on public.admin_launch_tasks
for each row execute function public.touch_updated_at();

create or replace function public.audit_admin_launch_task_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  insert into public.admin_actions (admin_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    'launch_task_updated',
    'admin_launch_task',
    new.id,
    jsonb_build_object(
      'slug', new.slug,
      'status', new.status,
      'previous_status', old.status,
      'due_date', new.due_date,
      'has_notes', length(new.notes) > 0,
      'has_evidence', length(new.evidence) > 0
    )
  );
  return new;
end;
$$;

drop trigger if exists audit_admin_launch_task_change on public.admin_launch_tasks;
create trigger audit_admin_launch_task_change
after update of status, due_date, notes, evidence on public.admin_launch_tasks
for each row execute function public.audit_admin_launch_task_change();

insert into public.admin_launch_tasks (slug, phase, title, description, next_action, owner, priority, sort_order)
values
  ('release-review', 1, 'Review the release workspace', 'Confirm every pending code, asset, migration, and documentation change belongs in the active KurdLove release.', 'Review the working tree and split the approved work into intentional release commits.', 'codex', 'critical', 10),
  ('release-ci', 1, 'Lock the release commit', 'Run all source, admin, app, browser, and housekeeping gates against one immutable commit.', 'Run the complete release gate after the release commits are ready.', 'codex', 'critical', 20),
  ('account-deletion-worker', 2, 'Deploy scheduled account deletion', 'Deploy the deletion worker, managed secret, production schedule, and monitoring without exposing credentials in the app.', 'Deploy the function and configure the managed worker secret and daily schedule.', 'shared', 'critical', 30),
  ('account-deletion-proof', 2, 'Verify permanent account deletion', 'Prove immediate public closure, queued deletion, permanent cleanup, session revocation, and operator visibility.', 'Complete one disposable end-to-end deletion and retain the verification evidence.', 'admin', 'critical', 40),
  ('monitoring-alerts', 2, 'Activate crash monitoring and alerts', 'Configure managed Sentry values, source maps, privacy-safe events, alert ownership, and escalation rules.', 'Supply the production monitoring project values, then verify one controlled test error.', 'shared', 'high', 50),
  ('backup-restore', 2, 'Prove backup and restoration', 'Document backup ownership and prove that critical database and storage data can be restored.', 'Run a non-production restore drill and record recovery time and evidence.', 'codex', 'high', 60),
  ('email-confirmation', 3, 'Verify email confirmation', 'Confirm a real user receives and opens the registration confirmation link on a physical device.', 'Register a disposable address, open the email on mobile, and record pass or failure.', 'admin', 'critical', 70),
  ('password-reset', 3, 'Verify password recovery', 'Confirm the reset email, deep link, password change, old-password rejection, and new login.', 'Complete the full reset flow on iPhone and Android.', 'admin', 'critical', 80),
  ('apple-sign-in', 3, 'Complete Apple sign-in', 'Configure Apple identity, redirect values, private-email handling, account linking, and physical-device verification.', 'Finish the Apple Developer configuration and test first and returning sign-in.', 'external', 'critical', 90),
  ('google-sign-in', 3, 'Complete Google sign-in', 'Configure the correct iOS, Android, and web clients and verify account linking and returning sign-in.', 'Create the production OAuth clients and run the physical-device sign-in matrix.', 'external', 'high', 100),
  ('admin-mfa-matrix', 3, 'Verify admin roles and MFA', 'Prove ordinary admin, super-admin, inactive admin, deleted account, missing MFA, and expired-session boundaries.', 'Run the automated role matrix and retain audit-log evidence.', 'codex', 'critical', 110),
  ('payment-provider', 4, 'Configure store products and RevenueCat', 'Create Apple and Google products, entitlements, API keys, webhook authorization, and receipt ownership.', 'Complete provider accounts and enter managed production credentials.', 'external', 'critical', 120),
  ('payment-sandbox', 4, 'Pass the payment sandbox matrix', 'Verify purchase, restore, renewal, cancellation, refund, receipts, webhook idempotency, and entitlement removal.', 'Run the full Apple and Google sandbox matrix before enabling public payment UI.', 'shared', 'critical', 130),
  ('push-credentials', 5, 'Configure APNs and FCM', 'Configure native push credentials and ensure provider secrets remain server-side.', 'Add Apple and Google push credentials to the managed build environment.', 'external', 'critical', 140),
  ('push-device-matrix', 5, 'Pass native push delivery', 'Receive, open, and route notifications on iPhone and Android in foreground, background, and closed states.', 'Register real devices and complete all six delivery states.', 'admin', 'critical', 150),
  ('beta-onboarding', 6, 'Complete ten real beta profiles', 'All ten invited testers must complete onboarding, consent, profile fields, and their own approved photos.', 'Guide the ten testers through onboarding and approve valid photos in admin.', 'admin', 'critical', 160),
  ('beta-activity', 6, 'Complete the real beta activity round', 'Run genuine dating, match, chat, community, Q&A, event, service, notification, safety, and moderation scenarios.', 'Assign each tester a scenario and clear every genuine-data requirement.', 'admin', 'critical', 170),
  ('launch-data-report', 6, 'Clear the launch-data gate', 'The launch report must pass without synthetic public activity or disposable lifecycle rows.', 'Re-run the launch-data report after each beta session until every requirement passes.', 'codex', 'critical', 180),
  ('device-regression', 7, 'Complete physical-device regression', 'Test permissions, deep links, cold start, resume, offline use, poor network, interrupted uploads, and representative screen sizes.', 'Run the signed build matrix on small and large iPhone and Android devices.', 'shared', 'critical', 190),
  ('accessibility-localization', 7, 'Complete accessibility and language QA', 'Verify screen readers, dynamic text, contrast, focus, keyboard behavior, RTL readiness, and final supported languages.', 'Test the signed candidates with accessibility settings and every launch language.', 'shared', 'high', 200),
  ('public-urls-legal', 8, 'Publish legal and support URLs', 'Publish privacy, terms, community rules, support, and account-deletion pages under final public URLs.', 'Confirm legal company details and publish the five permanent URLs.', 'admin', 'critical', 210),
  ('store-business', 8, 'Complete store business setup', 'Finish Apple and Google identity, agreements, tax, banking, age rating, privacy declarations, and reviewer access.', 'Complete every outstanding App Store Connect and Play Console agreement.', 'admin', 'critical', 220),
  ('store-listing', 8, 'Prepare store listings', 'Create final screenshots, descriptions, keywords, categories, review notes, contact details, and test credentials.', 'Capture final signed-build screenshots and complete both store listings.', 'shared', 'high', 230),
  ('internal-distribution', 9, 'Pass TestFlight and Play Internal Testing', 'Distribute the immutable candidates, collect tester results, fix blockers, and approve the final release decision.', 'Upload signed candidates and complete both internal testing rounds before public review.', 'shared', 'critical', 240)
on conflict (slug) do update set
  phase = excluded.phase,
  title = excluded.title,
  description = excluded.description,
  next_action = excluded.next_action,
  owner = excluded.owner,
  priority = excluded.priority,
  sort_order = excluded.sort_order;

comment on table public.admin_launch_tasks is 'Persistent admin-owned launch checklist and release evidence for KurdLove.';
