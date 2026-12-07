CREATE OR REPLACE FUNCTION public.can_access_conversation(target_conversation_id uuid, viewer_user_id uuid DEFAULT auth.uid())
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    viewer_user_id is not null
    and public.is_conversation_member(target_conversation_id, viewer_user_id)
    and not exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id = target_conversation_id
        and cm.user_id <> viewer_user_id
        and public.has_block_between(viewer_user_id, cm.user_id)
    );
$function$

