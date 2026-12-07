-- Reference only; requires separate approval and a fresh state check.
begin;
drop trigger reports_moderation_fields_guard on public.reports;
drop function public.guard_report_moderation_fields();
delete from supabase_migrations.schema_migrations
where version = '202609290006' and name = 'report_moderation_field_guards';
commit;
