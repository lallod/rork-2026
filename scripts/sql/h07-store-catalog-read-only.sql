select /* H07 configuration evidence, inside the existing read-only transaction. */ jsonb_build_object(
  'read_only', current_setting('transaction_read_only'),
  'database', current_database(),
  'tls', (select ssl from pg_stat_ssl where pid = pg_backend_pid()),
  'plans_total', (select count(*) from public.membership_plans),
  'plans', coalesce((
    select jsonb_agg(to_jsonb(plan_row) order by sort_order, slug)
    from (
      select slug, name, description, price_label, features, limits, active, sort_order
      from public.membership_plans
      order by sort_order, slug
      limit 100
    ) plan_row
  ), '[]'::jsonb),
  'store_products_total', (select count(*) from public.store_products),
  'store_products', coalesce((
    select jsonb_agg(to_jsonb(product_row) order by provider, product_id)
    from (
      select provider, product_id, tier, billing_period, active
      from public.store_products
      order by provider, product_id
      limit 100
    ) product_row
  ), '[]'::jsonb),
  'tables', (
    select jsonb_agg(jsonb_build_object(
      'name', c.relname,
      'rls', c.relrowsecurity,
      'anon_insert', has_table_privilege('anon', c.oid, 'INSERT'),
      'anon_update', has_table_privilege('anon', c.oid, 'UPDATE'),
      'anon_delete', has_table_privilege('anon', c.oid, 'DELETE'),
      'authenticated_insert', has_table_privilege('authenticated', c.oid, 'INSERT'),
      'authenticated_update', has_table_privilege('authenticated', c.oid, 'UPDATE'),
      'authenticated_delete', has_table_privilege('authenticated', c.oid, 'DELETE')
    ) order by c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname in ('store_products', 'subscription_entitlements', 'payment_receipts')
      and c.relkind = 'r'
  ),
  'recording_functions', (
    select jsonb_agg(jsonb_build_object(
      'name', p.proname,
      'signature', pg_get_function_identity_arguments(p.oid),
      'security_definer', p.prosecdef,
      'definition_md5', md5(pg_get_functiondef(p.oid)),
      'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
      'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE'),
      'service_role_execute', has_function_privilege('service_role', p.oid, 'EXECUTE')
    ) order by p.proname)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('service_record_store_transaction', 'service_record_revenuecat_transaction')
  )
) as configuration;
