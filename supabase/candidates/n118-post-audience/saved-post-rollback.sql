begin;
drop policy saved_post_visible_insert_guard on public.saved_items;
drop policy saved_post_visible_update_guard on public.saved_items;
commit;
