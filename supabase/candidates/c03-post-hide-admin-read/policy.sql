-- C03 staging candidate. Permanent installation requires scoped owner approval.
-- Preserve member ownership and all writes; only active admins gain SELECT.
create policy "post_hides_admin_read" on public.post_hides
for select to authenticated
using ((select public.is_admin()));
