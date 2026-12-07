-- Reference only; requires separate approval and a fresh state check.
begin;
drop trigger reports_synthetic_parent_guard on public.reports;
drop function public.guard_report_synthetic_parent();
delete from supabase_migrations.schema_migrations
where version = '202609290007' and name = 'report_synthetic_parent_guards';
commit;
