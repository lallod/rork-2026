begin;

-- N118: a guessed post ID must not bypass its current audience on save.
-- Existing ownership policies still apply. Keep old references readable for
-- removal; display resolves the parent through its current read policy.
create policy saved_post_visible_insert_guard on public.saved_items
as restrictive for insert to authenticated
with check (
  item_type <> 'post' or exists (
    select 1 from public.posts p where p.id=saved_items.item_id
      and p.status='approved' and p.deleted_at is null
  )
);

create policy saved_post_visible_update_guard on public.saved_items
as restrictive for update to authenticated using (true)
with check (
  item_type <> 'post' or exists (
    select 1 from public.posts p where p.id=saved_items.item_id
      and p.status='approved' and p.deleted_at is null
  )
);

commit;
