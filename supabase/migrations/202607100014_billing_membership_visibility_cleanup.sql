-- Keep paid memberships, open payments, and live service listings tied to active real profiles.

create or replace function public.is_succeeded_payment_for_user(payment_row_id uuid, profile_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.payment_transactions pt
    where pt.id = payment_row_id
      and pt.user_id = profile_user_id
      and pt.status = 'succeeded'
  )
$$;

create or replace function public.cleanup_billing_membership_for_unavailable_profile(profile_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_unavailable_public_profile(profile_user_id) then
    return;
  end if;

  update public.memberships
  set tier = 'free',
      status = 'inactive',
      current_period_end = null,
      updated_at = now()
  where user_id = profile_user_id
    and (tier <> 'free' or status in ('active', 'restored'));

  update public.payment_transactions
  set status = 'cancelled',
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
        'cancelled_reason', 'profile_unavailable',
        'cancelled_at', now()
      ),
      updated_at = now()
  where user_id = profile_user_id
    and status in ('pending', 'processing', 'requires_action');

  update public.service_listings sl
  set status = 'cancelled',
      cancelled_at = coalesce(sl.cancelled_at, now()),
      updated_at = now()
  where sl.status in ('pending_payment', 'pending_review', 'active')
    and exists (
      select 1
      from public.service_providers sp
      where sp.id = sl.provider_id
        and sp.owner_id = profile_user_id
    );
end;
$$;

create or replace function public.cleanup_orphan_billing_membership_dependents()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.memberships m
  set tier = 'free',
      status = 'inactive',
      current_period_end = null,
      updated_at = now()
  where (m.tier <> 'free' or m.status in ('active', 'restored'))
    and not public.is_real_active_profile(m.user_id);

  update public.payment_transactions pt
  set status = 'cancelled',
      metadata = coalesce(pt.metadata, '{}'::jsonb) || jsonb_build_object(
        'cancelled_reason', 'payer_unavailable',
        'cancelled_at', now()
      ),
      updated_at = now()
  where pt.status in ('pending', 'processing', 'requires_action')
    and (pt.user_id is null or not public.is_real_active_profile(pt.user_id));

  update public.service_listings sl
  set status = 'cancelled',
      cancelled_at = coalesce(sl.cancelled_at, now()),
      updated_at = now()
  where sl.status in ('pending_payment', 'pending_review', 'active')
    and (
      not public.is_writable_service_provider(sl.provider_id)
      or (
        sl.payment_transaction_id is not null
        and not exists (
          select 1
          from public.payment_transactions pt
          join public.service_providers sp on sp.id = sl.provider_id
          where pt.id = sl.payment_transaction_id
            and pt.user_id = sp.owner_id
            and pt.status in ('pending', 'processing', 'requires_action', 'succeeded')
            and public.is_real_active_profile(pt.user_id)
        )
      )
      or (
        sl.status = 'active'
        and (
          sl.payment_transaction_id is null
          or not exists (
            select 1
            from public.payment_transactions pt
            join public.service_providers sp on sp.id = sl.provider_id
            where pt.id = sl.payment_transaction_id
              and pt.user_id = sp.owner_id
              and pt.status = 'succeeded'
              and public.is_real_active_profile(pt.user_id)
          )
        )
      )
    );
end;
$$;

create or replace function public.cleanup_profile_billing_membership_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.cleanup_billing_membership_for_unavailable_profile(new.user_id);
  perform public.cleanup_orphan_billing_membership_dependents();
  return new;
end;
$$;

drop trigger if exists profiles_billing_membership_dependents_cleanup on public.profiles;
create trigger profiles_billing_membership_dependents_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status in ('deleted', 'hidden')
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_billing_membership_trigger();

create or replace function public.guard_membership_visible_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.tier = 'free' and new.status not in ('active', 'restored') then
    return new;
  end if;

  perform public.require_real_active_profile(new.user_id, 'Paid membership');
  return new;
end;
$$;

drop trigger if exists memberships_visible_user_guard on public.memberships;
create trigger memberships_visible_user_guard
before insert or update of user_id, tier, status on public.memberships
for each row
execute function public.guard_membership_visible_user();

create or replace function public.guard_payment_transaction_visible_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status not in ('pending', 'processing', 'requires_action', 'succeeded') then
    return new;
  end if;

  perform public.require_real_active_profile(new.user_id, 'Payment transaction payer');
  return new;
end;
$$;

drop trigger if exists payment_transactions_visible_user_guard on public.payment_transactions;
create trigger payment_transactions_visible_user_guard
before insert or update of user_id, status on public.payment_transactions
for each row
execute function public.guard_payment_transaction_visible_user();

create or replace function public.guard_service_listing_visible_provider()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  provider_owner_id uuid;
begin
  if new.status in ('cancelled', 'expired', 'rejected') then
    return new;
  end if;

  select sp.owner_id
  into provider_owner_id
  from public.service_providers sp
  where sp.id = new.provider_id;

  if new.status = 'active' then
    if not public.is_visible_saved_item('service', new.provider_id) then
      raise exception 'Active service listing requires an approved visible provider.';
    end if;
  elsif not public.is_writable_service_provider(new.provider_id) then
    raise exception 'Service listing requires a writable provider.';
  end if;

  if new.payment_transaction_id is not null and not exists (
    select 1
    from public.payment_transactions pt
    where pt.id = new.payment_transaction_id
      and pt.user_id = provider_owner_id
      and pt.status in ('pending', 'processing', 'requires_action', 'succeeded')
      and public.is_real_active_profile(pt.user_id)
  ) then
    raise exception 'Service listing payment must belong to the provider owner.';
  end if;

  if new.status = 'active'
    and (
      new.payment_transaction_id is null
      or not public.is_succeeded_payment_for_user(new.payment_transaction_id, provider_owner_id)
    ) then
    raise exception 'Active service listing requires a succeeded provider-owner payment.';
  end if;

  return new;
end;
$$;

drop trigger if exists service_listings_visible_provider_guard on public.service_listings;
create trigger service_listings_visible_provider_guard
before insert or update of provider_id, status, payment_transaction_id on public.service_listings
for each row
execute function public.guard_service_listing_visible_provider();

do $$
declare
  unavailable_profile_id uuid;
begin
  for unavailable_profile_id in
    select user_id
    from public.profiles
    where deleted_at is not null
      or status in ('deleted', 'hidden')
      or coalesce(is_synthetic_user, false) = true
  loop
    perform public.cleanup_billing_membership_for_unavailable_profile(unavailable_profile_id);
  end loop;

  perform public.cleanup_orphan_billing_membership_dependents();
end $$;
