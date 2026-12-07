-- Read-only, C01 account-register prerequisites. Run only in the named staging project.
select jsonb_build_object(
  'target', (select to_jsonb(t) from c01_integration_assurance.target t),
  'legacy_records', (select count(*) from c01_integration_assurance.integrations),
  'legacy_digest', (select encode(sha256(convert_to(
    coalesce(jsonb_agg(to_jsonb(i) order by integration_id),'[]'::jsonb)::text,'UTF8')),'hex')
    from c01_integration_assurance.integrations i),
  'legacy_events', (select count(*) from c01_integration_assurance.events),
  'account_extension_exists', to_regclass('c01_integration_assurance.accounts') is not null,
  'account_rpc_exists', to_regprocedure('public.admin_record_integration_account(jsonb,jsonb)') is not null,
  'admin_count', (select count(*) from public.profiles where role in ('admin','super_admin')),
  'target_guard', pg_get_functiondef('c01_integration_assurance.validate_target(jsonb,boolean)'::regprocedure),
  'active_admin_guard', pg_get_functiondef('public.is_admin()'::regprocedure)
) as c01_preflight;
