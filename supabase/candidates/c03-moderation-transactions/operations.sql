-- Local C03 candidate. Install together with the three matching Edge handlers.
-- Existing photo/media moderation is intentionally not replaced.
begin;

create schema c03_moderation;
revoke all on schema c03_moderation from public, anon, authenticated, service_role;

create function c03_moderation.require_actor(actor uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare reviewer public.profiles%rowtype;
begin
  select * into reviewer from public.profiles where user_id = actor for share;
  if reviewer.user_id is null or coalesce(reviewer.role::text, '') not in ('admin', 'super_admin')
     or reviewer.status::text is distinct from 'active' or reviewer.deleted_at is not null
     or coalesce(reviewer.is_synthetic_user, false) then
    raise exception using errcode = '42501', message = 'An active real administrator is required.';
  end if;
end;
$$;
revoke all on function c03_moderation.require_actor(uuid) from public, anon, authenticated, service_role;

create function public.admin_moderate_content_atomic(actor_id_value uuid, command_value jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
<<content_action>>
declare
  kind text := command_value->>'targetType';
  target_id uuid;
  decision text := command_value->>'status';
  reason text := case when jsonb_typeof(command_value->'reason') = 'string' then nullif(left(btrim(command_value->>'reason'), 1000), '') end;
  target_table text;
  old_status text;
  target_user uuid;
  queue_status public.moderation_status;
  extra_set text := '';
begin
  perform c03_moderation.require_actor(actor_id_value);
  if jsonb_typeof(command_value) is distinct from 'object'
     or jsonb_typeof(command_value->'targetType') is distinct from 'string'
     or jsonb_typeof(command_value->'targetId') is distinct from 'string'
     or jsonb_typeof(command_value->'status') is distinct from 'string' then
    raise exception using errcode = '22023', message = 'Missing targetType, targetId, or status';
  end if;
  target_id := (command_value->>'targetId')::uuid;
  target_table := case kind
    when 'profile_verification' then 'profile_verifications'
    when 'service_provider' then 'service_providers'
    when 'service' then 'services' when 'service_offering' then 'service_offerings'
    when 'service_listing' then 'service_listings' when 'service_review' then 'service_reviews'
    when 'event' then 'events' when 'post' then 'posts' when 'post_comment' then 'post_comments'
    when 'story' then 'stories' when 'question' then 'questions' when 'answer' then 'answers'
  end;
  if target_table is null then
    raise exception using errcode = '22023', message = 'Unsupported moderation target';
  end if;
  if (kind = 'profile_verification' and decision not in ('approved','rejected'))
     or (kind = 'service_listing' and decision not in ('active','rejected','cancelled','expired'))
     or (kind not in ('profile_verification','service_listing') and decision not in ('approved','rejected','hidden','deleted')) then
    raise exception using errcode = '22023', message = 'Unsupported moderation status';
  end if;
  execute format('select status::text from public.%I where id = $1 for update', target_table)
    into old_status using target_id;
  if old_status is null then
    raise exception using errcode = 'P0002', message = 'Moderation target not found';
  end if;
  if kind = 'profile_verification' then
    extra_set := ', reviewed_at = now(), reviewed_by = $2';
  elsif kind = 'service_provider' and decision = 'approved' then
    extra_set := ', approved_at = now()';
  elsif kind = 'service_listing' then
    extra_set := case decision when 'active' then ', activated_at = now()'
      when 'cancelled' then ', cancelled_at = now()' when 'expired' then ', expires_at = now()' else '' end;
  end if;
  -- Identifiers and status literals are allowlisted above; row IDs stay parameters.
  execute format('update public.%I set status = %L%s where id = $1', target_table, decision, extra_set)
    using target_id, actor_id_value;
  queue_status := case decision when 'active' then 'approved' when 'cancelled' then 'hidden'
    when 'expired' then 'hidden' else decision::public.moderation_status end;
  update public.content_moderation_queue q set status = queue_status, reviewed_at = now(), reviewed_by = actor_id_value
    where q.target_type = kind and q.target_id = content_action.target_id and q.status = 'pending';
  if kind = 'profile_verification' then
    select user_id into target_user from public.profile_verifications where id = target_id;
    if target_user is not null then
      update public.profiles set verification_status = case decision when 'approved' then 'verified' else 'rejected' end,
        verified_at = case decision when 'approved' then now() else null end where user_id = target_user;
      if not found then raise exception using errcode = 'P0002', message = 'Verification profile not found'; end if;
    end if;
  end if;
  insert into public.admin_actions(admin_id, action, target_type, target_id, metadata)
    values(actor_id_value, 'admin_moderate_content', kind, target_id, jsonb_build_object('status', decision, 'reason', reason));
  insert into public.moderation_status_events(target_type, target_id, previous_status, next_status, actor_id, reason, metadata)
    values(kind, target_id, old_status, decision, actor_id_value,
      coalesce(reason, format('Admin set %s status to %s.', kind, decision)), jsonb_build_object('source','admin-moderate-content'));
  return jsonb_build_object('moderated', true);
end;
$$;
revoke all on function public.admin_moderate_content_atomic(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admin_moderate_content_atomic(uuid, jsonb) to service_role;

create function public.admin_moderate_report_atomic(actor_id_value uuid, command_value jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  report_id uuid;
  decision text := command_value->>'status';
  note text;
  report_row public.reports%rowtype;
  kind text;
  target_table text;
  id_column text := 'id';
  target_id uuid;
  old_status text;
  target_exists boolean;
  moderated_target jsonb := null;
begin
  perform c03_moderation.require_actor(actor_id_value);
  if jsonb_typeof(command_value) is distinct from 'object'
     or jsonb_typeof(command_value->'reportId') is distinct from 'string'
     or jsonb_typeof(command_value->'status') is distinct from 'string'
     or decision not in ('pending','approved','rejected','hidden','deleted') then
    raise exception using errcode = '22023', message = 'Unsupported report request';
  end if;
  report_id := (command_value->>'reportId')::uuid;
  note := coalesce(case when jsonb_typeof(command_value->'resolutionNote') = 'string' then nullif(left(btrim(command_value->>'resolutionNote'), 1000), '') end,
    format('Admin set report status to %s.', decision));
  select * into report_row from public.reports where id = report_id for update;
  if report_row.id is null then raise exception using errcode = 'P0002', message = 'Report not found'; end if;
  if decision in ('hidden','deleted') then
    kind := replace(lower(btrim(report_row.target_type)), '-', '_');
    if kind in ('profile','user','account') then
      kind := 'profile'; target_table := 'profiles'; id_column := 'user_id';
      target_id := coalesce(report_row.target_user_id, report_row.target_id);
    else
      if kind = 'comment' then kind := 'post_comment'; end if;
      target_table := case kind
        when 'service_provider' then 'service_providers' when 'service' then 'services'
        when 'service_review' then 'service_reviews' when 'event' then 'events'
        when 'post' then 'posts' when 'post_comment' then 'post_comments'
        when 'story' then 'stories' when 'question' then 'questions' when 'answer' then 'answers'
        when 'profile_photo' then 'profile_photos' when 'conversation' then 'conversations' when 'message' then 'messages'
      end;
      target_id := coalesce(report_row.target_id, report_row.target_user_id);
    end if;
    if target_table is null or target_id is null then
      raise exception using errcode = '22023', message = 'Unsupported report target';
    end if;
    execute format('select true, %s from public.%I where %I = $1 for update',
      case when kind in ('conversation','message') then 'null::text' else 'status::text' end, target_table, id_column)
      into target_exists, old_status using target_id;
    if not coalesce(target_exists,false) then raise exception using errcode = 'P0002', message = 'Report target not found'; end if;
    if kind in ('conversation','message') then
      execute format('update public.%I set deleted_at = now() where %I = $1', target_table, id_column) using target_id;
    else
      execute format('update public.%I set status = %L%s where %I = $1', target_table, decision,
        case decision when 'deleted' then ', deleted_at = now()' else '' end, id_column) using target_id;
    end if;
    moderated_target := jsonb_build_object('targetType',kind,'targetId',target_id,'status',decision);
    insert into public.moderation_status_events(target_type, target_id, previous_status, next_status, actor_id, reason, metadata)
      values(kind,target_id,old_status,decision,actor_id_value,note,jsonb_build_object('source','moderate-report','report_id',report_id));
  end if;
  update public.reports set status = decision::public.moderation_status,
    resolved_at = case decision when 'pending' then null else now() end,
    resolved_by = case decision when 'pending' then null else actor_id_value end,
    resolution_note = case decision when 'pending' then null else note end where id = report_id;
  insert into public.admin_actions(admin_id, action, target_type, target_id, metadata)
    values(actor_id_value,'moderate_report','report',report_id,jsonb_build_object('status',decision,'resolutionNote',note,'moderatedTarget',moderated_target));
  insert into public.moderation_status_events(target_type, target_id, previous_status, next_status, actor_id, reason, metadata)
    values('report',report_id,report_row.status::text,decision,actor_id_value,note,jsonb_build_object('source','moderate-report','moderatedTarget',moderated_target));
  return jsonb_build_object('moderated',true,'moderatedTarget',moderated_target);
end;
$$;
revoke all on function public.admin_moderate_report_atomic(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admin_moderate_report_atomic(uuid, jsonb) to service_role;

create function public.admin_update_safety_atomic(actor_id_value uuid, command_value jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
<<safety_action>>
declare
  operation text := command_value->>'action';
  block_id uuid;
  viewer_id uuid;
  other_id uuid;
  post_id uuid;
  restoring boolean;
  deletion_time timestamptz;
  target_kind text;
  target_id uuid;
  audit_metadata jsonb;
  block_row public.blocks%rowtype;
begin
  perform c03_moderation.require_actor(actor_id_value);
  if jsonb_typeof(command_value) is distinct from 'object'
     or jsonb_typeof(command_value->'action') is distinct from 'string'
     or operation not in ('deactivate_block','restore_block','deactivate_profile_hide','restore_profile_hide','deactivate_post_hide','restore_post_hide') then
    raise exception using errcode = '22023', message = 'Unsupported safety action';
  end if;
  restoring := operation like 'restore_%';
  deletion_time := case when restoring then null else now() end;
  audit_metadata := jsonb_build_object('safety_action',operation);
  if operation in ('deactivate_block','restore_block') then
    if jsonb_typeof(command_value->'blockId') is distinct from 'string' then raise exception using errcode = '22023', message = 'Missing blockId'; end if;
    block_id := (command_value->>'blockId')::uuid;
    select * into block_row from public.blocks where id = block_id for update;
    if block_row.id is null then raise exception using errcode = 'P0002', message = 'Block row not found'; end if;
    viewer_id := block_row.blocker_id; other_id := block_row.blocked_id; target_kind := 'block'; target_id := block_id;
  elsif operation in ('deactivate_profile_hide','restore_profile_hide') then
    if jsonb_typeof(command_value->'viewerId') is distinct from 'string' or jsonb_typeof(command_value->'hiddenUserId') is distinct from 'string' then
      raise exception using errcode = '22023', message = 'Missing viewerId or hiddenUserId';
    end if;
    viewer_id := (command_value->>'viewerId')::uuid; other_id := (command_value->>'hiddenUserId')::uuid;
    perform 1 from public.profile_hides h where h.viewer_id = safety_action.viewer_id and h.hidden_user_id = other_id for update;
    if not found then raise exception using errcode = 'P0002', message = 'Profile hide row not found'; end if;
    target_kind := 'profile_hide'; target_id := viewer_id;
    audit_metadata := audit_metadata || jsonb_build_object('viewer_id',viewer_id,'hidden_user_id',other_id);
  else
    if jsonb_typeof(command_value->'userId') is distinct from 'string' or jsonb_typeof(command_value->'postId') is distinct from 'string' then
      raise exception using errcode = '22023', message = 'Missing userId or postId';
    end if;
    viewer_id := (command_value->>'userId')::uuid; post_id := (command_value->>'postId')::uuid;
    perform 1 from public.post_hides h where h.user_id = viewer_id and h.post_id = safety_action.post_id for update;
    if not found then raise exception using errcode = 'P0002', message = 'Post hide row not found'; end if;
    target_kind := 'post_hide'; target_id := post_id;
    audit_metadata := audit_metadata || jsonb_build_object('user_id',viewer_id,'post_id',post_id);
  end if;
  if restoring then
    perform 1 from public.profiles where user_id in (viewer_id,other_id) order by user_id for share;
    if target_kind = 'block' and (not public.is_real_active_profile(viewer_id) or not public.is_real_active_profile(other_id)) then
      raise exception using errcode = '22023', message = 'Blocks can only be restored between active real profiles.';
    elsif target_kind = 'profile_hide' and (not public.is_real_active_profile(viewer_id) or not public.is_real_active_profile(other_id)) then
      raise exception using errcode = '22023', message = 'Profile hides can only be restored between active real profiles.';
    elsif target_kind = 'post_hide' then
      if not public.is_real_active_profile(viewer_id) then raise exception using errcode = '22023', message = 'Post hides can only be restored for active real profiles.'; end if;
      perform 1 from public.posts where id = post_id for share;
      if not public.is_visible_moderation_target('post',post_id) then raise exception using errcode = '22023', message = 'Post hides can only be restored for visible production posts.'; end if;
    end if;
    if viewer_id = other_id then raise exception using errcode = '22023', message = 'A profile cannot block or hide itself.'; end if;
  end if;
  if target_kind = 'block' then
    update public.blocks set deleted_at = deletion_time where id = block_id;
  elsif target_kind = 'profile_hide' then
    update public.profile_hides h set deleted_at = deletion_time where h.viewer_id = safety_action.viewer_id and h.hidden_user_id = other_id;
  else
    update public.post_hides h set deleted_at = deletion_time where h.user_id = viewer_id and h.post_id = safety_action.post_id;
  end if;
  insert into public.admin_actions(admin_id,action,target_type,target_id,metadata)
    values(actor_id_value,'admin_update_safety_data',target_kind,target_id,audit_metadata);
  return jsonb_build_object('updated',true);
end;
$$;
revoke all on function public.admin_update_safety_atomic(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admin_update_safety_atomic(uuid, jsonb) to service_role;

commit;
