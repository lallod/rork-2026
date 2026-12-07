-- Versioned reader: preserve the legacy RPC while returning the latest bounded page.
create index if not exists beta_synthetic_profile_messages_history_idx
  on public.beta_synthetic_profile_messages(sender_id, profile_id, created_at desc, id desc)
  where deleted_at is null;

create or replace function public.beta_synthetic_profile_message_page(
  profile_id_value uuid,
  result_limit integer default 200,
  before_created_at_value timestamptz default null,
  before_message_id_value uuid default null,
  message_id_value uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  page_limit integer := least(200, greatest(1, coalesce(result_limit, 200)));
  result_value jsonb;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  perform public.require_real_active_profile(current_user_id, 'Message reader');
  if profile_id_value is null or not public.is_visible_beta_synthetic_profile(profile_id_value) then
    raise exception 'Conversation is not available.' using errcode = '42501';
  end if;
  if (before_created_at_value is null) <> (before_message_id_value is null)
    or (message_id_value is not null and before_message_id_value is not null)
    or (before_created_at_value is not null and not isfinite(before_created_at_value)) then
    raise exception 'Invalid message history cursor.' using errcode = '22023';
  end if;

  with candidates as materialized (
    select item.*
    from public.beta_synthetic_profile_messages item
    where item.sender_id = current_user_id
      and item.profile_id = profile_id_value
      and item.deleted_at is null
      and (message_id_value is null or item.id = message_id_value)
      and (before_created_at_value is null
        or (item.created_at, item.id) < (before_created_at_value, before_message_id_value))
    order by item.created_at desc, item.id desc
    limit page_limit + 1
  ), page as (
    select * from candidates order by created_at desc, id desc limit page_limit
  )
  select jsonb_build_object(
    'messages', coalesce((select jsonb_agg(jsonb_build_object(
      'id', item.id::text,
      'conversationId', 'ai-chat:' || item.profile_id::text,
      'senderId', item.sender_id::text,
      'recipientId', item.profile_id::text,
      'text', item.body,
      'createdAt', item.created_at,
      'read', true,
      'type', item.message_type,
      'mediaUri', item.media_uri,
      'mediaAssetId', item.media_asset_id,
      'sharedEntityType', item.shared_entity_type,
      'sharedEntityId', item.shared_entity_id,
      'sharedEntityTitle', item.shared_entity_title,
      'sharedEntityImage', item.shared_entity_image,
      'sharedEntityMeta', item.shared_entity_meta
    ) order by item.created_at, item.id) from page item), '[]'::jsonb),
    'hasMore', (select count(*) > page_limit from candidates)
  ) into result_value;
  return result_value;
end;
$$;

revoke all on function public.beta_synthetic_profile_message_page(uuid, integer, timestamptz, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.beta_synthetic_profile_message_page(uuid, integer, timestamptz, uuid, uuid)
  to authenticated;

comment on function public.beta_synthetic_profile_message_page(uuid, integer, timestamptz, uuid, uuid) is
  'Own AI-test chat messages only; latest-first keyset pages emitted chronologically, or an exact message lookup.';
