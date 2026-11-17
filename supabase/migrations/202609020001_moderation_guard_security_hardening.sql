-- Keep the generic moderation trigger private and align profile-photo inserts
-- with the controlled moderation rollout.

create or replace function public.guard_member_moderated_content()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  allowed_insert_status text := tg_argv[0];
  column_name text;
  old_row jsonb;
  new_row jsonb := to_jsonb(new);
  old_status text;
  new_status text := new_row->>'status';
  argument_index integer;
  review_resubmission_actor text := current_setting('kurdlove.service_review_resubmission', true);
begin
  if auth.role() = 'service_role'
    or public.is_admin()
    or session_user in ('postgres', 'supabase_admin') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if tg_table_name = 'profile_photos' then
      allowed_insert_status := case
        when public.media_feature_enabled('media_moderation_pending') then 'pending'
        else 'approved'
      end;
    end if;

    if new_status is distinct from allowed_insert_status then
      raise exception 'The initial moderation status is not allowed.' using errcode = '42501';
    end if;
    return new;
  end if;

  old_row := to_jsonb(old);
  old_status := old_row->>'status';

  if tg_table_name = 'service_reviews'
    and review_resubmission_actor = coalesce(auth.uid()::text, '')
    and new_status = 'pending'
    and new_row->>'reviewer_id' = coalesce(auth.uid()::text, '') then
    return new;
  end if;

  if new_status is distinct from old_status then
    raise exception 'Members cannot change moderation status.' using errcode = '42501';
  end if;

  if old_status is distinct from 'pending'
    and (not (new_row ? 'deleted_at') or new_row->>'deleted_at' is null) then
    for argument_index in 1..(tg_nargs - 1) loop
      column_name := tg_argv[argument_index];
      if (new_row -> column_name) is distinct from (old_row -> column_name) then
        raise exception 'Published content must be resubmitted for moderation before editing.' using errcode = '42501';
      end if;
    end loop;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_member_moderated_content() from public, anon, authenticated;

notify pgrst, 'reload schema';
