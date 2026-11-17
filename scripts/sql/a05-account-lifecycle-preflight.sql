select jsonb_build_object(
  'database', current_database(),
  'retention', (select jsonb_agg(jsonb_build_object(
    'key', policy_key, 'days', retention_days, 'status', status,
    'requiresLegalReview', requires_legal_review
  ) order by policy_key) from public.data_retention_policies),
  'deletionQueue', (select jsonb_build_object(
    'due', count(*) filter (where status in ('requested', 'failed') and scheduled_for <= now()),
    'processing', count(*) filter (where status = 'processing')
  ) from public.account_deletion_requests),
  'functions', (select jsonb_agg(jsonb_build_object(
    'name', p.proname, 'arguments', pg_get_function_identity_arguments(p.oid)
  ) order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'export_my_data', 'service_begin_account_deletion',
      'service_claim_account_deletions', 'service_complete_account_deletion'
    )),
  'profilePolicies', (select jsonb_agg(jsonb_build_object(
    'name', policyname, 'command', cmd, 'roles', roles, 'using', qual, 'check', with_check
  ) order by policyname) from pg_policies where schemaname = 'public' and tablename = 'profiles')
) as preflight;
