begin;

alter table public.app_content_blocks enable row level security;

revoke all on table public.app_content_blocks from anon;
revoke all on table public.app_content_blocks from authenticated;
grant select on table public.app_content_blocks to anon;
grant select, insert, update, delete on table public.app_content_blocks to authenticated;

drop policy if exists "app_content_blocks_read_public_active" on public.app_content_blocks;
drop policy if exists "app_content_blocks_read_anon_active" on public.app_content_blocks;
drop policy if exists "app_content_blocks_read_authenticated_active" on public.app_content_blocks;
drop policy if exists "app_content_blocks_write_admin" on public.app_content_blocks;

create policy "app_content_blocks_read_anon_active"
on public.app_content_blocks
for select
to anon
using (active);

create policy "app_content_blocks_read_authenticated_active"
on public.app_content_blocks
for select
to authenticated
using (active or public.is_admin());

create policy "app_content_blocks_write_admin"
on public.app_content_blocks
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

commit;
