-- Inactive C03 correction: business conflicts must not trigger PostgREST transaction retries.
-- Keep the caller's transaction boundary; no grants, roles, policies or receipts change.
DO $guard$
BEGIN
  IF encode(sha256(convert_to(pg_get_functiondef(
    'public.admin_execute_moderation(uuid,text,jsonb,uuid,text)'::regprocedure), 'UTF8')), 'hex')
    <> 'd41ee39572dfe39a8f56dcdda579c709bae3684fd14b470c9993aaec611d3ef1' THEN
    RAISE EXCEPTION 'C03_CONFLICT_SOURCE_MISMATCH';
  END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.admin_execute_moderation(actor_id_value uuid, operation_value text, command_value jsonb, request_id_value uuid, expected_version_value text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
    if previous.request_hash <> request_hash_value then raise exception 'C03_REPLAY_CONFLICT' using errcode = 'PT409'; end if;
    return previous.receipt;
  end if;
  state := c03_moderation.snapshot(operation_value, command_value);
  if state->>'version' is distinct from expected_version_value then raise exception 'C03_STATE_CONFLICT' using errcode = 'PT409'; end if;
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
$function$

