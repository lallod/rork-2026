-- Reference only. Verify exact activated state first. No member content or existing function is removed.
begin;
drop trigger service_listings_member_authority_guard on public.service_listings;
drop function public.guard_service_listing_member_authority();
delete from supabase_migrations.schema_migrations where version='202611040002';
notify pgrst,'reload schema';
commit;
