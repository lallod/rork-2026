-- Inactive C03 candidate. No changes to accepted moderation/operator functions.
create function c03_data_edits.require_profile(target uuid)
returns void language plpgsql set search_path = pg_catalog, public as $$
declare row_value public.profiles%rowtype;
begin
  select * into row_value from public.profiles where user_id = target for share;
  if row_value.user_id is null then raise exception 'C03_EDIT_NOT_FOUND' using errcode = 'P0002'; end if;
  if row_value.status::text is distinct from 'active' or row_value.deleted_at is not null or coalesce(row_value.is_synthetic_user,false) then
    raise exception 'C03_EDIT_NOT_EDITABLE' using errcode = 'PT409';
  end if;
end;
$$;

-- Keep the former parent/owner checks inside the write transaction and lock the
-- rows whose lifecycle determines edit eligibility until audit and receipt commit.
create function c03_data_edits.require_content(kind text, target uuid)
returns void language plpgsql set search_path = pg_catalog, public as $$
declare config jsonb; row_value jsonb; owner_column text;
begin
  config := c03_data_edits.config('content',kind);
  if config is null then raise exception 'C03_EDIT_INVALID' using errcode = '22023'; end if;
  execute format('select to_jsonb(r) from public.%I r where id=$1 for update',config->>'table') into row_value using target;
  if row_value is null then raise exception 'C03_EDIT_NOT_FOUND' using errcode = 'P0002'; end if;
  if row_value->>'deleted_at' is not null or row_value->>'status' = 'deleted' then
    raise exception 'C03_EDIT_NOT_EDITABLE' using errcode = 'PT409';
  end if;
  owner_column := case kind when 'service_provider' then 'owner_id' when 'event' then 'organizer_id'
    when 'question' then 'author_id' when 'post' then 'author_id' when 'story' then 'author_id'
    when 'answer' then 'author_id' when 'post_comment' then 'author_id'
    when 'profile_photo' then 'user_id' when 'profile_verification' then 'user_id'
    when 'service_review' then 'reviewer_id' when 'report' then 'reporter_id' end;
  if owner_column is not null then perform c03_data_edits.require_profile((row_value->>owner_column)::uuid); end if;
  if kind in ('service','service_offering') then
    perform c03_data_edits.require_content('service_provider',(row_value->>'provider_id')::uuid);
  elsif kind = 'service_review' then
    perform c03_data_edits.require_content('service',(row_value->>'service_id')::uuid);
  elsif kind = 'answer' then
    perform c03_data_edits.require_content('question',(row_value->>'question_id')::uuid);
  elsif kind = 'post_comment' then
    perform c03_data_edits.require_content('post',(row_value->>'post_id')::uuid);
  elsif kind = 'report' then
    if row_value->>'target_user_id' is not null then perform c03_data_edits.require_profile((row_value->>'target_user_id')::uuid); end if;
    if row_value->>'target_id' is not null and public.is_visible_moderation_target(row_value->>'target_type',(row_value->>'target_id')::uuid) is distinct from true then
      raise exception 'C03_EDIT_NOT_EDITABLE' using errcode = 'PT409';
    end if;
  end if;
end;
$$;

create function public.admin_execute_data_edit(actor_id_value uuid, operation_value text, request_id_value uuid, command_value jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  actor public.profiles%rowtype; previous c03_data_edits.receipts%rowtype;
  hash_value bytea; receipt_value jsonb; result_value jsonb; config jsonb; payload jsonb;
  key_value text; target uuid; id_column text; fields text[]; field text; field_type text;
  assignments text; columns_sql text; values_sql text; saved_id uuid; action_value text; metadata_value jsonb;
begin
  select * into actor from public.profiles where user_id=actor_id_value for share;
  if actor.user_id is null or coalesce(actor.role::text,'') not in ('admin','super_admin') or actor.status::text is distinct from 'active'
    or actor.deleted_at is not null or coalesce(actor.is_synthetic_user,false) then raise exception 'C03_EDIT_DENIED' using errcode = '42501'; end if;
  if coalesce(operation_value,'') not in ('master','profile','content') or request_id_value is null
    or request_id_value::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'C03_EDIT_INVALID' using errcode = '22023';
  end if;
  -- A receipt-only retry writes a tombstone when the original never committed.
  -- A delayed original is then fenced out. Neither browser storage nor receipts
  -- retain the edited member data, only a hash, actor, IDs and result metadata.
  perform pg_advisory_xact_lock(hashtextextended('c03-data:' || actor_id_value::text || ':' || request_id_value::text,0));
  select * into previous from c03_data_edits.receipts where actor_id=actor_id_value and request_id=request_id_value;
  hash_value := case when command_value is not null then sha256(convert_to(command_value::text,'UTF8')) end;
  if found then
    if previous.operation <> operation_value or (hash_value is not null and previous.request_hash is not null and previous.request_hash <> hash_value) then
      raise exception 'C03_EDIT_REPLAY_CONFLICT' using errcode = 'PT409';
    end if;
    return previous.receipt;
  end if;
  if command_value is null then
    receipt_value := jsonb_build_object('format','kurdlove.data-edit-receipt.v1','operation',operation_value,
      'requestId',request_id_value,'outcome','not_applied','result',null);
    insert into c03_data_edits.receipts(actor_id,request_id,operation,receipt) values(actor_id_value,request_id_value,operation_value,receipt_value);
    return receipt_value;
  end if;
  if jsonb_typeof(command_value) is distinct from 'object' or octet_length(command_value::text)>65536
    or not (command_value ?& array['key','targetId','values'])
    or exists(select 1 from jsonb_object_keys(command_value) k where k not in ('key','targetId','values'))
    or jsonb_typeof(command_value->'key') is distinct from 'string' or jsonb_typeof(command_value->'values') is distinct from 'object' then
    raise exception 'C03_EDIT_INVALID' using errcode = '22023';
  end if;
  key_value := command_value->>'key'; config := c03_data_edits.config(operation_value,key_value); payload := command_value->'values';
  if config is null or payload='{}'::jsonb then raise exception 'C03_EDIT_INVALID' using errcode = '22023'; end if;
  if config ? 'adminRoles' and not (config->'adminRoles' ? actor.role::text) then raise exception 'C03_EDIT_DENIED' using errcode = '42501'; end if;
  if command_value->'targetId' <> 'null'::jsonb and (jsonb_typeof(command_value->'targetId') <> 'string'
    or command_value->>'targetId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'C03_EDIT_INVALID' using errcode = '22023';
  end if;
  target := (command_value->>'targetId')::uuid;
  if operation_value <> 'master' and target is null then raise exception 'C03_EDIT_INVALID' using errcode = '22023'; end if;
  select array_agg(k order by k) into fields from jsonb_object_keys(payload) k;
  foreach field in array fields loop
    if not (config->'fields' ? field) then raise exception 'C03_EDIT_INVALID' using errcode = '22023'; end if;
    field_type := config->'fields'->>field;
    if payload->field <> 'null'::jsonb then
      if (field_type in ('text','date','date_time') and jsonb_typeof(payload->field)<>'string')
        or (field_type in ('integer','float') and jsonb_typeof(payload->field)<>'number')
        or (field_type='boolean' and jsonb_typeof(payload->field)<>'boolean')
        or (field_type='text_array' and jsonb_typeof(payload->field)<>'array') then
        raise exception 'C03_EDIT_INVALID' using errcode = '22023';
      end if;
      if field_type='text_array' and exists(select 1 from jsonb_array_elements(payload->field) v where jsonb_typeof(v)<>'string') then
        raise exception 'C03_EDIT_INVALID' using errcode = '22023';
      end if;
    end if;
  end loop;
  id_column := case when operation_value='profile' then 'user_id' else 'id' end;
  if operation_value='profile' then perform c03_data_edits.require_profile(target);
  elsif operation_value='content' then perform c03_data_edits.require_content(key_value,target); end if;
  select string_agg(format('%I=v.%I',f,f),','),string_agg(format('%I',f),','),string_agg(format('v.%I',f),',')
    into assignments,columns_sql,values_sql from unnest(fields) f;
  if operation_value='master' and target is null then
    execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I,$1) v returning %I',
      config->>'table',columns_sql,values_sql,config->>'table',id_column) into saved_id using payload;
    action_value := 'admin_create_master_data';
  elsif operation_value='profile' and config->>'mode'='upsert' then
    select string_agg(format('%I=excluded.%I',f,f),',') into assignments from unnest(fields) f;
    execute format('insert into public.%I (%I,%s) select $2,%s from jsonb_populate_record(null::public.%I,$1) v on conflict (%I) do update set %s returning %I',
      config->>'table',id_column,columns_sql,values_sql,config->>'table',id_column,assignments,id_column) into saved_id using payload,target;
  else
    execute format('update public.%I r set %s from jsonb_populate_record(null::public.%I,$1) v where r.%I=$2 returning r.%I',
      config->>'table',assignments,config->>'table',id_column,id_column) into saved_id using payload,target;
  end if;
  if saved_id is null then raise exception 'C03_EDIT_NOT_FOUND' using errcode = 'P0002'; end if;
  action_value := coalesce(action_value,case operation_value when 'master' then 'admin_update_master_data'
    when 'profile' then 'admin_update_profile_data' else 'admin_update_content_data' end);
  metadata_value := jsonb_build_object('table',config->>'table','fields',fields,'requestId',request_id_value);
  if operation_value='profile' then metadata_value := metadata_value || jsonb_build_object('section',key_value); end if;
  insert into public.admin_actions(admin_id,action,target_type,target_id,metadata)
    values(actor_id_value,action_value,config->>'targetType',saved_id,metadata_value);
  result_value := case operation_value when 'master' then jsonb_build_object('saved',true,'id',saved_id)
    when 'profile' then jsonb_build_object('updated',true,'section',key_value) else jsonb_build_object('updated',true,'targetType',key_value) end;
  receipt_value := jsonb_build_object('format','kurdlove.data-edit-receipt.v1','operation',operation_value,
    'requestId',request_id_value,'outcome','applied','result',result_value);
  insert into c03_data_edits.receipts(actor_id,request_id,operation,request_hash,receipt)
    values(actor_id_value,request_id_value,operation_value,hash_value,receipt_value);
  return receipt_value;
end;
$$;

revoke all on all functions in schema c03_data_edits from public, anon, authenticated, service_role;
revoke all on function public.admin_execute_data_edit(uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.admin_execute_data_edit(uuid,text,uuid,jsonb) to service_role;
