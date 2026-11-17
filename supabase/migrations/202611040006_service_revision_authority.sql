-- Published service content must return to review before ordinary member edits.
-- Trusted moderation/cleanup keeps its existing authority; billing is untouched.
create or replace function public.guard_service_content_member_authority()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_provider public.service_providers%rowtype;
  v_service public.services%rowtype;
  v_provider_id uuid;
  v_service_id uuid;
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') or public.is_admin() then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if auth.uid() is null or not public.is_real_active_profile(auth.uid()) then
    raise exception using errcode = '42501', message = 'Service editing is unavailable.';
  end if;
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;

  if tg_table_name = 'service_providers' then
    if coalesce(v_new->>'owner_id', v_old->>'owner_id') is distinct from auth.uid()::text then
      raise exception using errcode = '42501', message = 'Service editing is unavailable.';
    end if;
  else
    if tg_table_name = 'service_gallery' then
      v_service_id := coalesce(v_new->>'service_id', v_old->>'service_id')::uuid;
      select * into v_service from public.services where id = v_service_id;
      v_provider_id := v_service.provider_id;
    else
      v_provider_id := coalesce(v_new->>'provider_id', v_old->>'provider_id')::uuid;
    end if;
    select * into v_provider from public.service_providers where id = v_provider_id for update;
    if not found or v_provider.owner_id is distinct from auth.uid() then
      raise exception using errcode = '42501', message = 'Service editing is unavailable.';
    end if;
    -- Soft removal remains available, but cannot carry an unrelated content edit.
    if tg_op = 'UPDATE' and v_old->>'deleted_at' is null and v_new->>'deleted_at' is not null
      and v_new - 'deleted_at' - 'updated_at' = v_old - 'deleted_at' - 'updated_at' then
      return new;
    end if;
    if v_provider.status <> 'pending' or v_provider.deleted_at is not null
      or (tg_table_name = 'service_gallery' and (v_service.status <> 'pending' or v_service.deleted_at is not null)) then
      raise exception using errcode = '42501', message = 'Published services must return to review before editing.';
    end if;
  end if;

  if tg_table_name = 'service_gallery' then
    if tg_op = 'UPDATE' and (new.id is distinct from old.id or new.service_id is distinct from old.service_id) then
      raise exception using errcode = '42501', message = 'Service image ownership cannot change.';
    end if;
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if tg_op = 'INSERT' then
    if v_new->>'status' is distinct from 'pending' or v_new->>'approved_at' is not null or v_new->>'suspended_at' is not null then
      raise exception using errcode = '42501', message = 'The initial moderation status is not allowed.';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if v_old->>'status' is distinct from 'pending' then
      raise exception using errcode = '42501', message = 'Published services must return to review before editing.';
    end if;
    return old;
  end if;
  if v_new->>'status' is distinct from v_old->>'status'
    or v_new->'approved_at' is distinct from v_old->'approved_at'
    or v_new->'suspended_at' is distinct from v_old->'suspended_at'
    or (v_old->>'deleted_at' is not null and v_new->>'deleted_at' is null) then
    raise exception using errcode = '42501', message = 'Members cannot change moderation status.';
  end if;
  if v_old->>'status' is distinct from 'pending'
    and v_new - 'deleted_at' - 'updated_at' is distinct from v_old - 'deleted_at' - 'updated_at' then
    raise exception using errcode = '42501', message = 'Published services must return to review before editing.';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_service_content_member_authority() from public, anon, authenticated, service_role;
drop trigger if exists service_providers_member_moderation_guard on public.service_providers;
create trigger service_providers_member_moderation_guard before insert or update or delete on public.service_providers
for each row execute function public.guard_service_content_member_authority();
drop trigger if exists services_member_moderation_guard on public.services;
create trigger services_member_moderation_guard before insert or update or delete on public.services
for each row execute function public.guard_service_content_member_authority();
drop trigger if exists service_offerings_member_revision_guard on public.service_offerings;
create trigger service_offerings_member_revision_guard before insert or update or delete on public.service_offerings
for each row execute function public.guard_service_content_member_authority();
drop trigger if exists service_gallery_member_revision_guard on public.service_gallery;
create trigger service_gallery_member_revision_guard before insert or update or delete on public.service_gallery
for each row execute function public.guard_service_content_member_authority();

create or replace function public.get_service_revision_state(p_provider_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_provider public.service_providers%rowtype;
  v_service public.services%rowtype;
  v_offerings jsonb;
  v_gallery jsonb;
begin
  if auth.uid() is null or not public.is_real_active_profile(auth.uid()) then
    raise exception using errcode = '42501', message = 'Service editing is unavailable.';
  end if;
  select * into v_provider from public.service_providers
    where id = p_provider_id and owner_id = auth.uid() and status in ('approved', 'pending') and deleted_at is null;
  if not found or (select count(*) from public.services where provider_id = p_provider_id and deleted_at is null) <> 1 then
    raise exception using errcode = '42501', message = 'Service editing is unavailable.';
  end if;
  select * into v_service from public.services where provider_id = p_provider_id and deleted_at is null;
  if v_service.status is distinct from v_provider.status
    or exists(select 1 from public.service_offerings where provider_id = p_provider_id and deleted_at is null
      and (status is distinct from v_provider.status or service_id is distinct from v_service.id)) then
    raise exception using errcode = '42501', message = 'Service editing is unavailable.';
  end if;
  select jsonb_agg(to_jsonb(item) order by id) into v_offerings
    from public.service_offerings item where provider_id = p_provider_id and deleted_at is null;
  if v_offerings is null or jsonb_array_length(v_offerings) not between 1 and 20 then
    raise exception using errcode = '42501', message = 'Service editing is unavailable.';
  end if;
  select coalesce(jsonb_agg(to_jsonb(item) order by id), '[]'::jsonb) into v_gallery
    from public.service_gallery item where service_id = v_service.id;
  return jsonb_build_object('id', v_provider.id, 'ownerId', v_provider.owner_id,
    'name', coalesce(v_provider.business_name, v_provider.display_name), 'status', v_provider.status,
    'revision', md5(jsonb_build_object('provider', to_jsonb(v_provider), 'service', to_jsonb(v_service), 'offerings', v_offerings, 'gallery', v_gallery)::text));
end;
$$;

create or replace function public.prepare_service_revision(p_provider_id uuid, p_expected_revision text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_current jsonb;
  v_now timestamptz := clock_timestamp();
begin
  if auth.uid() is null or not public.is_real_active_profile(auth.uid()) then
    raise exception using errcode = '42501', message = 'Service editing is unavailable.';
  end if;
  if p_provider_id is null or p_expected_revision is null or p_expected_revision !~ '^[a-f0-9]{32}$' then
    raise exception using errcode = '22023', message = 'Check the service details.';
  end if;
  perform 1 from public.service_providers where id = p_provider_id and owner_id = auth.uid() and deleted_at is null for update;
  if not found then raise exception using errcode = '42501', message = 'Service editing is unavailable.'; end if;
  perform 1 from public.services where provider_id = p_provider_id order by id for update;
  perform 1 from public.service_offerings where provider_id = p_provider_id order by id for update;
  perform 1 from public.service_gallery where service_id in (select id from public.services where provider_id = p_provider_id) order by id for update;
  v_current := public.get_service_revision_state(p_provider_id);
  -- A retry may continue the current draft, but never repeats a moderation change.
  if v_current->>'status' = 'pending' then return v_current; end if;
  if v_current->>'revision' <> p_expected_revision then
    raise exception using errcode = '40001', message = 'This service changed. Your edits were not saved.';
  end if;
  update public.service_providers set status = 'pending', approved_at = null, updated_at = v_now where id = p_provider_id;
  update public.services set status = 'pending', updated_at = v_now where provider_id = p_provider_id and deleted_at is null;
  update public.service_offerings set status = 'pending', updated_at = v_now where provider_id = p_provider_id and deleted_at is null;
  return public.get_service_revision_state(p_provider_id);
end;
$$;

revoke all on function public.get_service_revision_state(uuid) from public, anon, service_role;
revoke all on function public.prepare_service_revision(uuid,text) from public, anon, service_role;
grant execute on function public.get_service_revision_state(uuid) to authenticated;
grant execute on function public.prepare_service_revision(uuid,text) to authenticated;
