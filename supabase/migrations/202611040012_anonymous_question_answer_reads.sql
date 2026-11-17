-- Check the parent without exposing an anonymous author's base-table row.
create function public.can_read_approved_question_answers_parent(question_id_value uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.questions question
    where question.id = question_id_value
      and question.status = 'approved'
      and question.deleted_at is null
      and public.is_real_active_profile(question.author_id)
      and not public.has_block_between((select auth.uid()), question.author_id)
      and (not coalesce(question.is_anonymous, false) or (select auth.uid()) is not null)
  );
$$;

revoke all on function public.can_read_approved_question_answers_parent(uuid) from public, anon, service_role;
grant execute on function public.can_read_approved_question_answers_parent(uuid) to authenticated;

alter policy answers_read_visible on public.answers
using (
  public.is_admin()
  or author_id = (select auth.uid())
  or (
    status = 'approved'
    and deleted_at is null
    and public.is_real_active_profile(author_id)
    and public.can_read_approved_question_answers_parent(question_id)
  )
);

alter policy answers_block_read_guard on public.answers
using (
  author_id = (select auth.uid())
  or public.is_admin()
  or (
    not public.has_block_between((select auth.uid()), author_id)
    and public.can_read_approved_question_answers_parent(question_id)
  )
);

notify pgrst, 'reload schema';
