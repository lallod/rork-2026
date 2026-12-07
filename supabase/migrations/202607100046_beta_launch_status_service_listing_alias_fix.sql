-- Fix beta launch status service listing count after assignment metadata rollout.

do $$
declare
  function_sql text;
begin
  select pg_get_functiondef('public.beta_launch_status()'::regprocedure)
  into function_sql;

  if function_sql is null then
    raise exception 'public.beta_launch_status() is missing';
  end if;

  function_sql := replace(
    function_sql,
    'sp.id = svc.provider_id where sp.owner_id = p.user_id and sl.status = ''active''',
    'sp.id = sl.provider_id where sp.owner_id = p.user_id and sl.status = ''active'''
  );

  execute function_sql;
end;
$$;
