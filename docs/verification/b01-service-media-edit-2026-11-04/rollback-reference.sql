-- Reference only. Preserve all rows and verify exact activated state before use.
begin;
drop function public.update_pending_service_media(uuid,jsonb,jsonb);
drop function public.get_pending_service_media(uuid);
delete from supabase_migrations.schema_migrations where version='202611040005';
notify pgrst,'reload schema';
commit;
