-- Edit one owned, unapproved service in place. Media, offerings and billing stay untouched.
create or replace function public.update_pending_service_provider_basics(
  p_provider_id uuid,
  p_expected_updated_at timestamptz,
  p_business_name text,
  p_bio text,
  p_location text,
  p_price_indication text
)
returns table (provider_id uuid, updated_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  provider public.service_providers%rowtype;
  business_name_value text := trim(coalesce(p_business_name, ''));
  bio_value text := trim(coalesce(p_bio, ''));
  location_value text := trim(coalesce(p_location, ''));
  price_value text := trim(coalesce(p_price_indication, ''));
begin
  if actor is null or not public.is_real_active_profile(actor) then
    raise exception 'Service editing is unavailable.' using errcode = '42501';
  end if;
  if p_provider_id is null or p_expected_updated_at is null
    or length(business_name_value) not between 2 and 160
    or length(bio_value) not between 2 and 4000
    or length(location_value) not between 2 and 160
    or length(price_value) > 160 then
    raise exception 'Check the service details.' using errcode = '22023';
  end if;

  select sp.* into provider from public.service_providers sp
  where sp.id = p_provider_id and sp.owner_id = actor and sp.deleted_at is null
  for update;
  if not found or provider.status::text <> 'pending' then
    raise exception 'Service editing is unavailable.' using errcode = '42501';
  end if;

  -- Reconcile a lost successful reply without a second mutation or a new profile.
  if provider.business_name is not distinct from business_name_value
    and provider.display_name is not distinct from business_name_value
    and provider.bio is not distinct from bio_value
    and provider.location_label is not distinct from location_value
    and coalesce(provider.price_indication, '') = price_value then
    return query select provider.id, provider.updated_at;
    return;
  end if;
  if provider.updated_at is distinct from p_expected_updated_at then
    raise exception 'This service changed. Your edits were not saved.' using errcode = '40001';
  end if;

  return query
    update public.service_providers sp set
      business_name = business_name_value,
      display_name = business_name_value,
      bio = bio_value,
      location_label = location_value,
      price_indication = nullif(price_value, ''),
      updated_at = pg_catalog.now()
    where sp.id = provider.id and sp.owner_id = actor and sp.deleted_at is null and sp.status = 'pending'
    returning sp.id, sp.updated_at;
end;
$$;

revoke all on function public.update_pending_service_provider_basics(uuid,timestamptz,text,text,text,text) from public, anon, service_role;
grant execute on function public.update_pending_service_provider_basics(uuid,timestamptz,text,text,text,text) to authenticated;
