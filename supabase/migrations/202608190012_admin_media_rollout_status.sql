-- Aggregate-only rollout status for the admin media operations panel.

create or replace function public.admin_media_rollout_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result_value jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.';
  end if;

  select coalesce(jsonb_object_agg(
    flag.key,
    jsonb_build_object(
      'stage', coalesce(nullif(flag.metadata->>'rollout_stage', ''), case when flag.enabled then 'percentage' else 'disabled' end),
      'qaUserCount', case
        when jsonb_typeof(flag.metadata->'qa_user_ids') = 'array'
          then jsonb_array_length(flag.metadata->'qa_user_ids')
        else 0
      end
    )
  ), '{}'::jsonb)
  into result_value
  from public.feature_flags flag
  where flag.key in (
    'media_pipeline_v2',
    'photo_blur_enabled',
    'media_moderation_pending',
    'media_cleanup_enabled'
  );

  return result_value;
end;
$$;

revoke all on function public.admin_media_rollout_status()
  from public, anon, authenticated, service_role;
grant execute on function public.admin_media_rollout_status()
  to authenticated, service_role;

notify pgrst, 'reload schema';
