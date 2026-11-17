select
  (select count(*)::integer from public.admin_launch_tasks) as task_count,
  (select count(*)::integer from public.admin_launch_tasks where owner = 'admin') as admin_task_count,
  (select count(*)::integer from public.admin_launch_tasks where owner in ('codex', 'shared')) as codex_task_count,
  (select relrowsecurity from pg_class where oid = 'public.admin_launch_tasks'::regclass) as rls_enabled,
  (select count(*)::integer from pg_policies where schemaname = 'public' and tablename = 'admin_launch_tasks') as policy_count,
  (select count(*)::integer from pg_trigger where tgrelid = 'public.admin_launch_tasks'::regclass and not tgisinternal) as trigger_count;
