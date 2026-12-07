-- Report creation returns the new report id to the reporter. Keep the row private
-- to the reporter and active admins so INSERT ... RETURNING works through RLS.

drop policy if exists "reports_admin_read" on public.reports;
drop policy if exists "reports_select_own_or_admin" on public.reports;
create policy "reports_select_own_or_admin" on public.reports
for select using (
  reporter_id = (select auth.uid())
  or public.is_admin()
);
