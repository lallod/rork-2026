-- Reference only. Check exact activated state before use. Preserve all rows.
begin;
drop function public.update_pending_service_catalogue(uuid,jsonb,jsonb);
drop function public.get_pending_service_catalogue(uuid);
delete from supabase_migrations.schema_migrations where version='202611040004';
notify pgrst,'reload schema';
commit;
