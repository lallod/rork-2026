-- Inactive C03 candidate. Apply after operations.sql, with the matching client/Edge protocol.
-- Never remove receipts to resolve an uncertain outcome: the same request ID must remain reusable.
begin;

create table c03_moderation.receipts (
  actor_id uuid not null,
  request_id uuid not null,
  request_hash bytea not null check (octet_length(request_hash) = 32),
  receipt jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (actor_id, request_id)
);
alter table c03_moderation.receipts enable row level security;
revoke all on c03_moderation.receipts from public, anon, authenticated, service_role;

create function c03_moderation.validate_command(operation text, command jsonb)
returns void language plpgsql set search_path = pg_catalog, public as $$
declare allowed text[]; required text[]; field text; value text;
begin
  if coalesce(operation, '') not in ('content','report','safety') or jsonb_typeof(command) is distinct from 'object'
    or octet_length(command::text) > 8192 then
    raise exception 'C03_INVALID' using errcode = '22023';
  end if;
  if operation = 'content' then
    allowed := array['targetType','targetId','status','reason']; required := array['targetType','targetId','status'];
  elsif operation = 'report' then
    allowed := array['reportId','status','resolutionNote']; required := array['reportId','status'];
  else
    value := command->>'action';
    if value in ('deactivate_block','restore_block') then allowed := array['action','blockId'];
    elsif value in ('deactivate_profile_hide','restore_profile_hide') then allowed := array['action','viewerId','hiddenUserId'];
    elsif value in ('deactivate_post_hide','restore_post_hide') then allowed := array['action','userId','postId'];
    else raise exception 'C03_INVALID' using errcode = '22023'; end if;
    required := allowed;
  end if;
  if exists(select 1 from jsonb_object_keys(command) key where not (key = any(allowed))) then
    raise exception 'C03_INVALID' using errcode = '22023';
  end if;
  foreach field in array required loop
    if jsonb_typeof(command->field) is distinct from 'string' then raise exception 'C03_INVALID' using errcode = '22023'; end if;
    if field like '%Id' and command->>field !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'C03_INVALID' using errcode = '22023';
    end if;
  end loop;
  foreach field in array array['reason','resolutionNote'] loop
    if command ? field and command->field <> 'null'::jsonb and
      (jsonb_typeof(command->field) <> 'string' or char_length(command->>field) > 1000) then
      raise exception 'C03_INVALID' using errcode = '22023';
    end if;
  end loop;
  value := command->>'status';
  if operation = 'report' and value not in ('pending','approved','rejected','hidden','deleted') then
    raise exception 'C03_INVALID' using errcode = '22023';
  elsif operation = 'content' then
    if command->>'targetType' = 'profile_verification' then allowed := array['approved','rejected'];
    elsif command->>'targetType' = 'profile_photo' then allowed := array['approved','rejected','hidden'];
    elsif command->>'targetType' = 'service_listing' then allowed := array['active','rejected','cancelled','expired'];
    else allowed := array['approved','rejected','hidden','deleted']; end if;
    if not (value = any(allowed)) then raise exception 'C03_INVALID' using errcode = '22023'; end if;
  end if;
end;
$$;

-- Row identity, complete row value and tuple version are all bound to the confirmation.
-- Locking is identical for prepare and execute; prepare never changes data or audit.
create function c03_moderation.snapshot(operation text, command jsonb)
returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare
  kind text; target_table text; id_column text := 'id'; target_id uuid;
  main_row jsonb; related_row jsonb; version text; visible_status text; target_status text;
begin
  perform c03_moderation.validate_command(operation, command);
  if operation = 'report' then
    select jsonb_build_object('row',to_jsonb(r),'tuple',r.xmin::text) into main_row
      from public.reports r where r.id = (command->>'reportId')::uuid for update;
    if main_row is null then raise exception 'C03_NOT_FOUND' using errcode = 'P0002'; end if;
    visible_status := main_row->'row'->>'status';
    if command->>'status' in ('hidden','deleted') then
      kind := replace(lower(btrim(main_row->'row'->>'target_type')), '-', '_');
      if kind in ('profile','user','account') then
        kind := 'profile'; id_column := 'user_id'; target_table := 'profiles';
        target_id := coalesce(main_row->'row'->>'target_user_id',main_row->'row'->>'target_id')::uuid;
      else
        if kind = 'comment' then kind := 'post_comment'; end if;
        target_id := coalesce(main_row->'row'->>'target_id',main_row->'row'->>'target_user_id')::uuid;
      end if;
    end if;
  elsif operation = 'content' then
    kind := command->>'targetType'; target_id := (command->>'targetId')::uuid;
  else
    kind := command->>'action';
    if kind in ('deactivate_block','restore_block') then
      select jsonb_build_object('row',to_jsonb(r),'tuple',r.xmin::text) into main_row from public.blocks r
        where r.id = (command->>'blockId')::uuid for update;
    elsif kind in ('deactivate_profile_hide','restore_profile_hide') then
      select jsonb_build_object('row',to_jsonb(r),'tuple',r.xmin::text) into main_row from public.profile_hides r
        where r.viewer_id = (command->>'viewerId')::uuid and r.hidden_user_id = (command->>'hiddenUserId')::uuid for update;
    else
      select jsonb_build_object('row',to_jsonb(r),'tuple',r.xmin::text) into main_row from public.post_hides r
        where r.user_id = (command->>'userId')::uuid and r.post_id = (command->>'postId')::uuid for update;
    end if;
    if main_row is null then raise exception 'C03_NOT_FOUND' using errcode = 'P0002'; end if;
    visible_status := case when main_row->'row'->>'deleted_at' is null then 'active' else 'inactive' end;
    kind := null;
  end if;
  if kind is not null then
    target_table := coalesce(target_table, case kind
      when 'profile_verification' then case when operation = 'content' then 'profile_verifications' end
      when 'profile_photo' then 'profile_photos'
      when 'service_provider' then 'service_providers' when 'service' then 'services'
      when 'service_offering' then case when operation = 'content' then 'service_offerings' end
      when 'service_listing' then case when operation = 'content' then 'service_listings' end
      when 'service_review' then 'service_reviews' when 'event' then 'events'
      when 'post' then 'posts' when 'post_comment' then 'post_comments'
      when 'story' then 'stories' when 'question' then 'questions' when 'answer' then 'answers'
      when 'conversation' then case when operation = 'report' then 'conversations' end
      when 'message' then case when operation = 'report' then 'messages' end end);
    if target_table is null or target_id is null then raise exception 'C03_INVALID' using errcode = '22023'; end if;
    execute format('select jsonb_build_object(''row'',to_jsonb(r),''tuple'',r.xmin::text) from public.%I r where r.%I = $1 for update',target_table,id_column)
      into related_row using target_id;
    if related_row is null then raise exception 'C03_NOT_FOUND' using errcode = 'P0002'; end if;
    if kind in ('conversation','message') then
      target_status := case when related_row->'row'->>'deleted_at' is null then 'active' else 'deleted' end;
    else target_status := related_row->'row'->>'status'; end if;
    if operation = 'content' then main_row := related_row; related_row := null; visible_status := target_status; end if;
  elsif operation = 'content' or (operation = 'report' and command->>'status' in ('hidden','deleted')) then
    raise exception 'C03_INVALID' using errcode = '22023';
  end if;
  version := encode(sha256(convert_to(jsonb_build_object('operation',operation,'command',command,
    'main',main_row,'related',related_row)::text,'UTF8')),'hex');
  return jsonb_build_object('format','kurdlove.moderation-preparation.v1','operation',operation,
    'version',version,'currentStatus',visible_status,'targetStatus',target_status);
end;
$$;

create function public.admin_prepare_moderation(actor_id_value uuid, operation_value text, command_value jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform c03_moderation.require_actor(actor_id_value);
  return c03_moderation.snapshot(operation_value, command_value);
end;
$$;

create function public.admin_execute_moderation(actor_id_value uuid, operation_value text, command_value jsonb,
  request_id_value uuid, expected_version_value text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare request_hash_value bytea; previous c03_moderation.receipts%rowtype; state jsonb; result jsonb; receipt_value jsonb;
begin
  perform c03_moderation.require_actor(actor_id_value);
  perform c03_moderation.validate_command(operation_value,command_value);
  if request_id_value is null or request_id_value::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or expected_version_value is null or expected_version_value !~ '^[0-9a-f]{64}$' then
    raise exception 'C03_INVALID' using errcode = '22023';
  end if;
  request_hash_value := sha256(convert_to(jsonb_build_object('operation',operation_value,'command',command_value,
    'expectedVersion',expected_version_value)::text,'UTF8'));
  -- Serialize only this actor/request pair. Hash collisions can wait, never share receipts.
  perform pg_advisory_xact_lock(hashtextextended(actor_id_value::text || ':' || request_id_value::text,0));
  select * into previous from c03_moderation.receipts where actor_id = actor_id_value and request_id = request_id_value;
  if found then
    if previous.request_hash <> request_hash_value then raise exception 'C03_REPLAY_CONFLICT' using errcode = '40001'; end if;
    return previous.receipt;
  end if;
  state := c03_moderation.snapshot(operation_value, command_value);
  if state->>'version' is distinct from expected_version_value then raise exception 'C03_STATE_CONFLICT' using errcode = '40001'; end if;
  if operation_value = 'content' then
    if command_value->>'targetType' = 'profile_photo' then
      result := public.admin_moderate_profile_photo_media((command_value->>'targetId')::uuid,
        (command_value->>'status')::public.moderation_status,command_value->>'reason',actor_id_value);
    else result := public.admin_moderate_content_atomic(actor_id_value,command_value); end if;
  elsif operation_value = 'report' then result := public.admin_moderate_report_atomic(actor_id_value,command_value);
  else result := public.admin_update_safety_atomic(actor_id_value,command_value); end if;
  receipt_value := jsonb_build_object('format','kurdlove.moderation-receipt.v1','operation',operation_value,
    'requestId',request_id_value,'expectedVersion',expected_version_value,'result',result);
  insert into c03_moderation.receipts(actor_id,request_id,request_hash,receipt)
    values(actor_id_value,request_id_value,request_hash_value,receipt_value);
  return receipt_value;
end;
$$;

revoke all on all functions in schema c03_moderation from public, anon, authenticated, service_role;
revoke all on function public.admin_prepare_moderation(uuid,text,jsonb) from public, anon, authenticated;
revoke all on function public.admin_execute_moderation(uuid,text,jsonb,uuid,text) from public, anon, authenticated;
grant execute on function public.admin_prepare_moderation(uuid,text,jsonb) to service_role;
grant execute on function public.admin_execute_moderation(uuid,text,jsonb,uuid,text) to service_role;
-- The guarded entry point owns the complete transaction; direct service calls cannot bypass it.
revoke execute on function public.admin_moderate_content_atomic(uuid,jsonb) from service_role;
revoke execute on function public.admin_moderate_report_atomic(uuid,jsonb) from service_role;
revoke execute on function public.admin_update_safety_atomic(uuid,jsonb) from service_role;
revoke execute on function public.admin_moderate_profile_photo_media(uuid,public.moderation_status,text,uuid) from service_role;
commit;
