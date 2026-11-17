-- Use the explicit event uniqueness constraint because the RPC intentionally
-- resolves same-named PL/pgSQL parameters in favor of variables.

do $$
declare
  function_definition text;
  old_conflict_target constant text := 'on conflict (provider, provider_event_id) do update';
  new_conflict_target constant text := 'on conflict on constraint payment_events_provider_provider_event_id_key do update';
begin
  select pg_get_functiondef(
    'public.service_record_revenuecat_transaction(uuid,text,text,text,text,text,integer,text,timestamptz,timestamptz,text,boolean,text,text,jsonb,bigint)'::regprocedure
  ) into function_definition;

  if function_definition is null or strpos(function_definition, old_conflict_target) = 0 then
    raise exception 'RevenueCat RPC conflict target could not be located.';
  end if;

  execute replace(function_definition, old_conflict_target, new_conflict_target);
end;
$$;
