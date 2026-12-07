-- Reference only: separate approval and exact activated-state verification required.
-- No reports or existing data are removed. Do not run against another package.
begin;
set local lock_timeout = '3s';
drop trigger reports_private_target_membership_guard on public.reports;
drop function public.guard_private_report_target_membership();
delete from supabase_migrations.schema_migrations where version = '202609290004';
notify pgrst, 'reload schema';
commit;
