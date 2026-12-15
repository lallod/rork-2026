-- New service listing periods are free until the existing super admin changes policy.
-- Paid history and existing periods are never repriced by a switch.
begin;

create table public.service_listing_billing (
  singleton boolean primary key default true check (singleton),
  requires_payment boolean not null default false,
  revision integer not null default 1 check (revision > 0)
);
alter table public.service_listing_billing enable row level security;
revoke all on public.service_listing_billing from public, anon, authenticated;
insert into public.service_listing_billing default values;

create function public.service_listing_policy()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('requires_payment', requires_payment, 'revision', revision)
  from public.service_listing_billing where singleton and auth.uid() is not null
$$;

create function public.set_service_listing_payment(p_required boolean, p_revision integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  result jsonb;
begin
  if auth.uid() is null or not public.is_admin()
    or public.current_user_role()::text is distinct from 'super_admin'
    or p_required is null then
    raise insufficient_privilege;
  end if;

  update public.service_listing_billing
  set requires_payment = p_required, revision = revision + 1
  where singleton and revision = p_revision and requires_payment <> p_required
  returning jsonb_build_object('requires_payment', requires_payment, 'revision', revision) into result;
  if not found then
    raise exception 'Reload the current listing policy before changing it.' using errcode = '40001';
  end if;
  insert into public.admin_actions(admin_id, action, target_type, metadata)
  values (auth.uid(), 'service_listing_payment_changed', 'service_listing_billing', result);
  return result;
end;
$$;

alter table public.service_listings
  add column is_free boolean not null default false,
  add constraint service_listing_free_period check (not is_free or (
    payment_transaction_id is null and listing_period in ('day','week','month','year')
    and status not in ('pending_payment','draft')
    and (status <> 'active' or (activated_at is not null and starts_at is not null
      and expires_at is not null and expires_at > starts_at and cancelled_at is null))
  ));

-- The owner RLS policy allows writing rows, so protect the funding decision separately.
create function public.guard_service_listing_free_flag()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_user not in ('postgres','supabase_admin','service_role') and
     (case when tg_op = 'INSERT' then new.is_free else new.is_free is distinct from old.is_free end) then
    raise insufficient_privilege;
  end if;
  return new;
end;
$$;
create trigger service_listings_free_flag_guard before insert or update on public.service_listings
for each row execute function public.guard_service_listing_free_flag();

create or replace function public.prevent_unpaid_service_listing_activation()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  payment_status text;
begin
  if new.status = 'active' and not new.is_free then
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

  if new.status = 'active' and not new.is_free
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
        sl.status = 'active' and not sl.is_free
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

-- Serialize on the provider. Only its first unpaid submission is automatically admitted.
-- Both versions of create_service_profile_with_offerings insert this same row.
create function public.admit_free_service_listing()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.service_providers where id = new.provider_id and status = 'pending'
    and owner_id = auth.uid() and deleted_at is null for update;
  if not found or exists (select 1 from public.service_listings
    where provider_id = new.provider_id and id <> new.id) then
    return new;
  end if;
  perform 1 from public.service_listing_billing where singleton and not requires_payment for share;
  if found then
    update public.service_listings set is_free = true, status = 'pending_review'
    where id = new.id;
  end if;
  return new;
end;
$$;
create trigger service_listings_admit_free after insert on public.service_listings
for each row when (new.status = 'pending_payment' and new.payment_transaction_id is null
  and new.listing_period in ('day','week','month','year') and new.cancelled_at is null
  and new.starts_at is null and new.expires_at is null and new.activated_at is null)
execute function public.admit_free_service_listing();

-- The agreed period starts on approval, even if the policy changed during review.
create function public.start_free_service_listing(p_provider uuid)
returns void language plpgsql security definer set search_path = '' set timezone = 'UTC'
as $$
begin
  update public.service_listings l
  set status = 'active', starts_at = now(), activated_at = now(), updated_at = now(),
      expires_at = now() + case l.listing_period
        when 'day' then interval '1 day' when 'week' then interval '1 week'
        when 'month' then interval '1 month' when 'year' then interval '1 year' end
  where l.provider_id = p_provider and l.is_free and l.status = 'pending_review'
    and l.cancelled_at is null and l.activated_at is null
    and not exists (select 1 from public.service_listings a where a.provider_id = p_provider
      and a.status = 'active' and (a.expires_at is null or a.expires_at > now()));
end;
$$;

create function public.approve_free_service_listing()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform public.start_free_service_listing(new.id);
  return new;
end;
$$;
create trigger service_providers_approve_free after update of status on public.service_providers
for each row when (new.status = 'approved' and old.status is distinct from new.status and new.deleted_at is null)
execute function public.approve_free_service_listing();

-- The owner can opt in an untouched unpaid listing or renew an expired one.
-- The latest row ID is a single-use precondition, including on concurrent retries.
create function public.claim_free_service_listing(p_listing_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  provider public.service_providers%rowtype;
  period public.service_listings%rowtype;
  granted uuid;
begin
  select sp.* into provider from public.service_providers sp
  join public.service_listings l on l.provider_id = sp.id
  where l.id = p_listing_id and sp.owner_id = auth.uid() and sp.deleted_at is null
    and sp.status in ('pending','approved') and public.is_real_active_profile(sp.owner_id)
  for update of sp;
  if not found then raise insufficient_privilege; end if;
  perform 1 from public.service_listing_billing where singleton and not requires_payment for share;
  if not found then raise insufficient_privilege; end if;

  select * into period from public.service_listings where provider_id = provider.id
  order by created_at desc, id desc limit 1 for update;
  if period.id is distinct from p_listing_id or period.cancelled_at is not null
    or period.listing_period not in ('day','week','month','year')
    or exists (select 1 from public.service_listings l where l.provider_id = provider.id
      and (l.status = 'pending_review' or (l.status = 'active' and (l.expires_at is null or l.expires_at > now())))) then
    raise insufficient_privilege;
  end if;
  if period.status = 'pending_payment' and period.payment_transaction_id is null
    and period.activated_at is null and period.starts_at is null and period.expires_at is null then
    update public.service_listings set is_free = true, status = 'pending_review', updated_at = now()
    where id = period.id returning id into granted;
  elsif period.status in ('expired','active') and period.expires_at <= now() then
    insert into public.service_listings (provider_id, listing_period, status, is_free)
    values (provider.id, period.listing_period, 'pending_review', true) returning id into granted;
  else
    raise insufficient_privilege;
  end if;
  if provider.status = 'approved' then
    perform public.start_free_service_listing(provider.id);
  end if;
  return granted;
end;
$$;

revoke all on function public.guard_service_listing_free_flag(), public.admit_free_service_listing(),
  public.start_free_service_listing(uuid), public.approve_free_service_listing() from public, anon, authenticated;
revoke all on function public.service_listing_policy(), public.set_service_listing_payment(boolean,integer),
  public.claim_free_service_listing(uuid) from public, anon, authenticated;
grant execute on function public.service_listing_policy(), public.set_service_listing_payment(boolean,integer),
  public.claim_free_service_listing(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
