-- Inactive C03 fix for the exact existing photo transaction. Refuse any different live body.
begin;
do $$
declare
  function_id regprocedure := 'public.admin_moderate_profile_photo_media(uuid,public.moderation_status,text,uuid)'::regprocedure;
  body text;
  definition text;
begin
  select prosrc into body from pg_proc where oid = function_id;
  if encode(sha256(convert_to(replace(body,E'\r\n',E'\n'),'UTF8')),'hex')
    <> 'c64ef793b33e07c1a5bc30ac06bba9fd5f812a3f00bcb608fa8595d3c847fd9f' then
    raise exception 'C03_PHOTO_BASELINE_MISMATCH';
  end if;
  definition := pg_get_functiondef(function_id);
  execute replace(definition,'  queue_status text;','  queue_status public.moderation_status;');
end;
$$;
commit;
