-- Read-only verification of the approved staging-only C01 account extension.
select jsonb_build_object(
  'target', (select to_jsonb(t) from c01_integration_assurance.target t),
  'legacy_records', (select count(*) from c01_integration_assurance.integrations),
  'legacy_digest', (select encode(sha256(convert_to(
    coalesce(jsonb_agg(to_jsonb(i) order by integration_id),'[]'::jsonb)::text,'UTF8')),'hex')
    from c01_integration_assurance.integrations i),
  'legacy_events', (select count(*) from c01_integration_assurance.events),
  'admin_count', (select count(*) from public.profiles where role in ('admin','super_admin')),
  'account_revision', (select revision from c01_integration_assurance.account_state where singleton),
  'account_records', (select count(*) from c01_integration_assurance.accounts),
  'account_events', (select count(*) from c01_integration_assurance.account_events),
  'tables', (select jsonb_agg(jsonb_build_object(
    'name',c.relname,'rls',c.relrowsecurity,'client_policies',
      (select count(*) from pg_policy where polrelid=c.oid),
    'client_acl', (select count(*) from aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
      where a.grantee=0 or a.grantee in (select oid from pg_roles where rolname in ('anon','authenticated','service_role')))
    ) order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='c01_integration_assurance' and c.relname in ('account_state','accounts','account_events')),
  'functions', (select jsonb_agg(jsonb_build_object(
    'name',n.nspname||'.'||p.proname,'security_definer',p.prosecdef,'config',p.proconfig,
    'body_sha256',encode(sha256(convert_to(btrim(replace(p.prosrc,E'\r\n',E'\n'),E' \t\r\n'),'UTF8')),'hex'),
    'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'),
    'anon_execute',has_function_privilege('anon',p.oid,'EXECUTE'),
    'service_execute',has_function_privilege('service_role',p.oid,'EXECUTE'),
    'public_acl', (select count(*) from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0)
    ) order by n.nspname,p.proname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where p.oid in ('c01_integration_assurance.validate_account(jsonb,jsonb)'::regprocedure,
      'public.admin_record_integration_account(jsonb,jsonb)'::regprocedure,
      'public.admin_read_integration_accounts(jsonb,integer)'::regprocedure))
) as c01_postflight;
