-- Before any free grants only. After a grant, disable future grants via admin and retain history.
begin;
lock table public.service_listings in access exclusive mode;
do $$
begin
  if exists (select 1 from public.service_listings where is_free) then
    raise exception 'Free periods exist. Retain their history and disable new grants via admin.';
  end if;
end;
$$;
drop trigger service_providers_approve_free on public.service_providers;
drop trigger service_listings_admit_free on public.service_listings;
drop trigger service_listings_free_flag_guard on public.service_listings;
drop function public.approve_free_service_listing(), public.admit_free_service_listing(),
  public.guard_service_listing_free_flag(), public.start_free_service_listing(uuid),
  public.claim_free_service_listing(uuid), public.set_service_listing_payment(boolean,integer),
  public.service_listing_policy();
alter table public.service_listings drop column is_free;
drop table public.service_listing_billing;

create or replace function public.prevent_unpaid_service_listing_activation()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  payment_status text;
begin
  if new.status = 'active' then
    if new.payment_transaction_id is null then
      raise exception 'Service listing rows must stay inactive and unstarted until listing payment succeeds';
    end if;

    select pt.status into payment_status
    from public.payment_transactions pt
    where pt.id = new.payment_transaction_id
      and pt.purpose in ('service_listing', 'service_listing_renewal');

    if payment_status is distinct from 'succeeded' then
      raise exception 'Service listing rows must stay inactive and unstarted until listing payment succeeds';
    end if;
  end if;

  return new;
end;
$$;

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
notify pgrst, 'reload schema';
commit;
