select
  (select count(*)::integer
   from (
     select ma.message_id
     from public.message_attachments ma
     group by ma.message_id
     having count(*) > 1
   ) duplicate_groups) as duplicate_message_attachment_groups,
  (select count(*)::integer
   from public.message_attachments ma
   where ma.message_id is null) as attachments_without_message_id;
