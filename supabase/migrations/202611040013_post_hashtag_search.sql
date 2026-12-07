-- Filter before pagination, without changing stored spelling or bypassing RLS.
create or replace function public.search_post_hashtags(p_tag text, p_exact boolean default true)
returns setof public.posts
language sql
stable
security invoker
set search_path = ''
as $$
  select p.*
  from public.posts p
  where (select auth.uid()) is not null
    and p.status = 'approved'
    and p.deleted_at is null
    and exists (
      select 1 from public.profiles profile
      where profile.user_id = p.author_id
        and profile.status = 'active'
        and profile.profile_completed_at is not null
        and profile.completion_score >= 70
        and profile.is_synthetic_user = false
        and profile.deleted_at is null
    )
    and exists (
      select 1
      from (
        select pg_catalog.unnest(p.hashtags) as value
        union all
        select match[1]
        from pg_catalog.regexp_matches(coalesce(p.body, ''), '#([[:alnum:]_]+)', 'g') as match
      ) tag
      cross join lateral (
        select pg_catalog.lower(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(tag.value, ''), '^#+', ''))) as value,
          pg_catalog.lower(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_tag, ''), '^#+', ''))) as needle
      ) normalized
      where normalized.value <> ''
        and case when coalesce(p_exact, true)
          then normalized.needle <> '' and normalized.value = normalized.needle
          else pg_catalog.strpos(normalized.value, normalized.needle) > 0
        end
    );
$$;

revoke all on function public.search_post_hashtags(text, boolean) from public, anon, service_role;
grant execute on function public.search_post_hashtags(text, boolean) to authenticated;
