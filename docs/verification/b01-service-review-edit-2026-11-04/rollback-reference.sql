-- Reference only; verify activated definitions before use. Keep every service/payment row.
begin;
drop trigger service_providers_member_moderation_guard on public.service_providers;
drop trigger services_member_moderation_guard on public.services;
drop trigger service_offerings_member_revision_guard on public.service_offerings;
drop trigger service_gallery_member_revision_guard on public.service_gallery;
CREATE TRIGGER service_providers_member_moderation_guard BEFORE INSERT OR UPDATE ON public.service_providers FOR EACH ROW EXECUTE FUNCTION guard_member_moderated_content('pending', 'display_name', 'bio');
CREATE TRIGGER services_member_moderation_guard BEFORE INSERT OR UPDATE ON public.services FOR EACH ROW EXECUTE FUNCTION guard_member_moderated_content('pending', 'category_id', 'title', 'description', 'price_label', 'location_label');
drop function public.prepare_service_revision(uuid,text);
drop function public.get_service_revision_state(uuid);
drop function public.guard_service_content_member_authority();
delete from supabase_migrations.schema_migrations where version='202611040006';
notify pgrst,'reload schema';
commit;
