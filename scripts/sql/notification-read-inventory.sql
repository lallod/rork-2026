select jsonb_build_object(
  'flags', (select jsonb_agg(jsonb_build_object('key', key, 'enabled', enabled, 'productionReady', metadata->'production_ready') order by key)
    from public.feature_flags where key in ('push_delivery_enabled')),
  'pushDevices', (select jsonb_build_object('total', count(*), 'active', count(*) filter (where disabled_at is null)) from public.push_devices),
  'notifications', (select jsonb_build_object(
    'total', count(*), 'active', count(*) filter (where deleted_at is null),
    'postWithActor', count(*) filter (where deleted_at is null and data->>'entityType' = 'post' and data ? 'actorId')
  ) from public.notifications),
  'activeBlocks', (select count(*) from public.blocks where deleted_at is null),
  'selectPolicies', (select jsonb_agg(jsonb_build_object('table', tablename, 'name', policyname, 'roles', roles, 'predicate', qual) order by tablename, policyname)
    from pg_policies where schemaname = 'public' and tablename in ('notifications', 'push_devices') and cmd in ('SELECT', 'ALL')),
  'blockTriggers', (select jsonb_agg(jsonb_build_object('trigger', t.tgname, 'function', p.proname, 'enabled', t.tgenabled) order by t.tgname)
    from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'public.blocks'::regclass and not t.tgisinternal),
  'pushWorkerPrivileges', jsonb_build_object(
    'anonClaim', has_function_privilege('anon', 'public.service_claim_push_delivery_queue(integer,uuid)', 'EXECUTE'),
    'memberClaim', has_function_privilege('authenticated', 'public.service_claim_push_delivery_queue(integer,uuid)', 'EXECUTE'),
    'memberCreateNotification', has_function_privilege('authenticated', 'public.create_real_activity_notification(uuid,text,text,text,jsonb)', 'EXECUTE')
  )
) as inventory;
