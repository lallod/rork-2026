-- N118 restrictive rollback: prevent new restricted publications while all
-- parent, media, sharing and direct-storage privacy guards stay installed.
-- Existing restricted rows/assets must never be made public by a rollback.
create or replace function public.post_audience_contract()
returns integer language sql stable set search_path = '' as $$ select 0 $$;
revoke all on function public.post_audience_contract() from public,anon,authenticated;
grant execute on function public.post_audience_contract() to authenticated;
notify pgrst, 'reload schema';
