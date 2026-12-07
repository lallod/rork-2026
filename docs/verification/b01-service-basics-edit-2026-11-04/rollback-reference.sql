-- Reference only; preserve all member rows. Verify exact activated state before use.
begin;
drop function public.update_pending_service_provider_basics(uuid,timestamptz,text,text,text,text);
delete from supabase_migrations.schema_migrations where version='202611040003';
notify pgrst,'reload schema';
commit;
