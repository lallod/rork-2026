-- Reference only: verify the exact activated state before any rollback. No content rows are deleted.
begin;
CREATE OR REPLACE FUNCTION public.is_public_service_provider(target_provider_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.service_providers sp
    where sp.id = target_provider_id
      and sp.status = 'approved'
      and sp.deleted_at is null
      and public.is_real_active_profile(sp.owner_id)
      and exists (
        select 1
        from public.service_listings sl
        where sl.provider_id = sp.id
          and sl.status = 'active'
      )
  );
$function$
;
alter policy "service_listings_select_visible_or_owner_or_admin" on public.service_listings using ((is_admin() OR is_current_service_provider_owner(provider_id) OR ((status = 'active'::service_listing_status) AND is_public_service_provider(provider_id))));
delete from supabase_migrations.schema_migrations where version='202611040001';
notify pgrst,'reload schema';
commit;
