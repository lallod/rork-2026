alter table public.admin_launch_tasks
  drop constraint if exists admin_launch_tasks_phase_check;

alter table public.admin_launch_tasks
  add constraint admin_launch_tasks_phase_check check (phase between 1 and 10);

insert into public.admin_launch_tasks (
  slug,
  phase,
  title,
  description,
  next_action,
  owner,
  priority,
  sort_order
)
values (
  'public-signup-cutover',
  10,
  'Open public registration last',
  'Keep beta invite enforcement active throughout closed testing. Remove the invite gate only after both store candidates, abuse controls, email delivery, legal consent, and launch approval have passed.',
  'At final public launch, disable the invite-only hook, set the reviewed public-signup flags, rebuild both apps, and repeat registration and abuse tests.',
  'shared',
  'critical',
  250
)
on conflict (slug) do update set
  phase = excluded.phase,
  title = excluded.title,
  description = excluded.description,
  next_action = excluded.next_action,
  owner = excluded.owner,
  priority = excluded.priority,
  sort_order = excluded.sort_order;

update public.admin_launch_tasks
set description = 'The secret-protected worker and daily server schedule are active; admin monitors every run and raises an alert after 36 hours without success.',
    next_action = 'Confirm the first automatic heartbeat after 03:17 UTC, then monitor only if admin reports attention.'
where slug = 'account-deletion-worker';

update public.admin_launch_tasks
set description = 'A disposable end-to-end proof confirmed immediate closure, session revocation, queued cleanup, permanent deletion, and operator visibility.',
    next_action = 'Retain the activation evidence and investigate only failed, stale, or legally held requests.'
where slug = 'account-deletion-proof';

update public.admin_launch_tasks
set description = 'Create Apple and Google products, entitlements, API keys, webhook authorization, and receipt ownership only after the free v1 flow is stable.',
    next_action = 'Keep payments disabled for v1, then complete provider accounts before starting a paid release.',
    priority = 'medium'
where slug = 'payment-provider';

update public.admin_launch_tasks
set description = 'Verify purchase, restore, renewal, cancellation, refund, receipts, webhook idempotency, and entitlement removal before enabling payment UI.',
    next_action = 'Run the full Apple and Google sandbox matrix in a later paid-release cycle.',
    priority = 'medium'
where slug = 'payment-sandbox';

update public.admin_launch_tasks
set description = 'Configure native push credentials and ensure provider secrets remain server-side after the core release candidate is stable.',
    next_action = 'Keep outbound push disabled until Apple and Google credentials are available.',
    priority = 'medium'
where slug = 'push-credentials';

update public.admin_launch_tasks
set next_action = 'Register real devices and complete all delivery states before enabling outbound push.',
    priority = 'medium'
where slug = 'push-device-matrix';

update public.admin_launch_tasks
set title = 'Lock v1 language and accessibility scope',
    description = 'Ship one complete English release first. Hide unfinished language choices, then verify screen readers, dynamic text, contrast, focus, keyboard behavior, and responsive text.',
    next_action = 'Confirm en-US as the only v1 store language and remove or disable incomplete language promises.',
    priority = 'critical'
where slug = 'accessibility-localization';

update public.admin_launch_tasks
set description = 'The five public routes are built and release-checked. Finalize operator identity, country, support email, and the permanent HTTPS origin before store submission.',
    next_action = 'Open /legal, confirm the operator details, set the four public environment values, deploy, and record the five final URLs.'
where slug = 'public-urls-legal';

comment on constraint admin_launch_tasks_phase_check on public.admin_launch_tasks is 'Launch phases run from release preparation through final public-signup cutover.';
