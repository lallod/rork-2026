-- Deterministic per-user rollout with an explicit QA preview allowlist.
-- Existing disabled flags remain disabled and no user behavior changes here.

create or replace function public.media_feature_enabled(target_key text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  flag_record record;
  current_user_id uuid := auth.uid();
  rollout_value integer := 0;
  rollout_bucket integer := 0;
begin
  select flag.enabled, flag.audience, flag.metadata
  into flag_record
  from public.feature_flags flag
  where flag.key = target_key;

  if flag_record.enabled is not true
    or flag_record.audience not in ('all', 'authenticated')
    or current_user_id is null then
    return false;
  end if;

  if coalesce(flag_record.metadata->'qa_user_ids', '[]'::jsonb) ? current_user_id::text then
    return true;
  end if;

  begin
    rollout_value := coalesce((flag_record.metadata->>'rollout_percentage')::integer, 0);
  exception when others then
    return false;
  end;

  if rollout_value <= 0 then
    return false;
  end if;
  if rollout_value >= 100 then
    return true;
  end if;

  rollout_bucket := mod(
    abs(hashtextextended(current_user_id::text || ':' || target_key, 0)::numeric),
    100
  )::integer;
  return rollout_bucket < rollout_value;
end;
$$;

revoke all on function public.media_feature_enabled(text) from public, anon;
grant execute on function public.media_feature_enabled(text) to authenticated;

notify pgrst, 'reload schema';
