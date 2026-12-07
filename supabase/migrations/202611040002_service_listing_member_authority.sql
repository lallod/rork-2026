-- Members may prepare unpaid listings or cancel them; billing owns paid periods.
-- Invoker context keeps ordinary writes distinct from trusted cleanup functions.
create or replace function public.guard_service_listing_member_authority()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status::text not in ('draft', 'pending_payment')
      or new.payment_transaction_id is not null
      or new.starts_at is not null
      or new.expires_at is not null
      or new.activated_at is not null
      or new.cancelled_at is not null then
      raise exception using errcode = '42501', message = 'Service listing activation is server-managed.';
    end if;
    return new;
  end if;

  if new.payment_transaction_id is distinct from old.payment_transaction_id
    or new.starts_at is distinct from old.starts_at
    or new.expires_at is distinct from old.expires_at
    or new.activated_at is distinct from old.activated_at then
    raise exception using errcode = '42501', message = 'Service listing billing fields are server-managed.';
  end if;

  if new.listing_period is distinct from old.listing_period
    and not (
      old.status::text in ('draft', 'pending_payment')
      and new.status::text in ('draft', 'pending_payment')
      and old.payment_transaction_id is null
      and new.payment_transaction_id is null
      and old.starts_at is null
      and old.expires_at is null
      and old.activated_at is null
    ) then
    raise exception using errcode = '42501', message = 'A paid service listing period cannot be changed by a member.';
  end if;

  if new.status is distinct from old.status then
    if new.status::text = 'cancelled'
      and old.status::text in ('draft', 'pending_payment', 'pending_review', 'active') then
      new.cancelled_at := coalesce(old.cancelled_at, pg_catalog.now());
    else
      raise exception using errcode = '42501', message = 'Service listing activation is server-managed.';
    end if;
  elsif new.cancelled_at is distinct from old.cancelled_at then
    raise exception using errcode = '42501', message = 'Service listing cancellation time is server-managed.';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_service_listing_member_authority() from public, anon, authenticated;

drop trigger if exists service_listings_member_authority_guard on public.service_listings;
create trigger service_listings_member_authority_guard
before insert or update on public.service_listings
for each row execute function public.guard_service_listing_member_authority();
