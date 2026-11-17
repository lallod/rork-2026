select
  (select count(*)::integer
   from (
     select m.sender_id, m.client_message_id
     from public.messages m
     where m.client_message_id is not null
     group by m.sender_id, m.client_message_id
     having count(*) > 1
   ) duplicate_groups) as duplicate_sender_client_message_groups,
  (select count(*)::integer
   from (
     select ma.message_id
     from public.message_attachments ma
     group by ma.message_id
     having count(*) > 1
   ) duplicate_groups) as duplicate_message_attachment_groups,
  (select count(*)::integer
   from public.message_attachments ma
   where not exists (
     select 1
     from public.messages m
     where m.id = ma.message_id
   )) as orphaned_message_attachments,
  (select count(*)::integer
   from public.message_attachments ma
   join public.messages m on m.id = ma.message_id
   join public.media_assets asset on asset.id = ma.media_asset_id
   where asset.owner_id <> m.sender_id) as cross_owner_message_attachments;
