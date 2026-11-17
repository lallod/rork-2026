update public.admin_launch_tasks
set phase = 6,
    sort_order = 155,
    title = 'Verify public test registration',
    description = 'Public registration is approved for the final real-user beta. Invitation codes are disabled while age, legal consent, email confirmation and abuse controls remain required.',
    next_action = 'Register real testers through the public link, monitor email delivery and rate limits, and record registration, confirmation, recovery and deletion evidence.',
    owner = 'shared',
    priority = 'critical',
    updated_at = now()
where slug = 'public-signup-cutover';

comment on function public.hook_restrict_signup_to_pending_beta_invite(jsonb)
is 'Legacy closed-beta signup hook retained for audit and possible future closed rounds. It must remain disabled during public registration.';
