-- Reference only. Requires separate approval and a fresh state check before use.
begin;
drop trigger reports_user_binding_guard on public.reports;
drop function public.guard_report_user_binding();
delete from supabase_migrations.schema_migrations
where version = '202609290005' and name = 'report_user_binding';
commit;
