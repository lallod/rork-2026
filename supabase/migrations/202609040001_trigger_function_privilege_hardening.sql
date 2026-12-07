-- Trigger functions are invoked by PostgreSQL itself and must not be exposed as
-- client-callable RPCs. Keep extension-owned functions untouched.

do $$
declare
  trigger_function record;
begin
  for trigger_function in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prorettype = 'trigger'::regtype
      and not exists (
        select 1
        from pg_depend d
        join pg_extension e on e.oid = d.refobjid
        where d.classid = 'pg_proc'::regclass
          and d.objid = p.oid
          and d.deptype = 'e'
      )
  loop
    execute format(
      'revoke all on function %s from public, anon, authenticated',
      trigger_function.signature
    );
  end loop;
end;
$$;

-- Pin the search path for the project-owned helpers reported by Security Advisor.
alter function public.touch_updated_at() set search_path = public;
alter function public.prevent_preview_paid_activation() set search_path = public;
alter function public.prevent_unpaid_service_listing_activation() set search_path = public;
alter function public.text_has_preview_marker(text) set search_path = public;
alter function public.normalize_beta_invite_code(text) set search_path = public;

notify pgrst, 'reload schema';
