-- Anonymous questions are exposed through a controlled projection so another
-- member never receives the stable author identifier from the base table.

drop policy if exists "questions_read_visible" on public.questions;
create policy "questions_read_visible" on public.questions
for select using (
  public.is_admin()
  or (
    coalesce(is_anonymous, false) = false
    and status = 'approved'
    and deleted_at is null
  )
);

create or replace function public.get_visible_questions(
  requested_question_id uuid default null,
  requested_city text default null,
  requested_language text default null,
  requested_category text default null,
  search_value text default null,
  result_limit integer default 25,
  result_offset integer default 0
)
returns table(
  id uuid,
  author_id uuid,
  title text,
  body text,
  category text,
  city text,
  country text,
  language text,
  is_anonymous boolean,
  status public.moderation_status,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  current_user_is_admin boolean := public.is_admin();
begin
  if current_user_id is null then
    raise exception 'Authentication required.';
  end if;

  return query
  select
    question.id,
    case
      when question.is_anonymous
        and question.author_id <> current_user_id
        and not current_user_is_admin
      then null
      else question.author_id
    end,
    question.title,
    question.body,
    question.category,
    question.city,
    question.country,
    question.language,
    question.is_anonymous,
    question.status,
    question.created_at
  from public.questions question
  where question.deleted_at is null
    and (question.status = 'approved' or question.author_id = current_user_id or current_user_is_admin)
    and public.is_real_active_profile(question.author_id)
    and (question.author_id = current_user_id or current_user_is_admin or not public.has_block_between(current_user_id, question.author_id))
    and (requested_question_id is null or question.id = requested_question_id)
    and (nullif(trim(requested_city), '') is null or question.city ilike '%' || trim(requested_city) || '%')
    and (nullif(trim(requested_language), '') is null or question.language = trim(requested_language))
    and (nullif(trim(requested_category), '') is null or question.category = trim(requested_category))
    and (
      nullif(trim(search_value), '') is null
      or question.title ilike '%' || trim(search_value) || '%'
      or question.body ilike '%' || trim(search_value) || '%'
      or question.city ilike '%' || trim(search_value) || '%'
    )
  order by question.created_at desc, question.id
  offset greatest(coalesce(result_offset, 0), 0)
  limit least(greatest(coalesce(result_limit, 25), 1), 100);
end;
$$;

revoke all on function public.get_visible_questions(uuid, text, text, text, text, integer, integer) from public, anon;
grant execute on function public.get_visible_questions(uuid, text, text, text, text, integer, integer) to authenticated;

notify pgrst, 'reload schema';
