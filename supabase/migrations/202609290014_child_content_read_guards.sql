-- Restrict child reads without changing existing owner/admin or write policies.
create policy comments_parent_read_guard on public.post_comments
as restrictive for select to anon, authenticated
using (
  author_id = (select auth.uid())
  or public.is_admin()
  or exists (
    select 1 from public.posts parent
    where parent.id = post_comments.post_id
      and parent.status = 'approved'
      and parent.deleted_at is null
  )
);

create policy answers_block_read_guard on public.answers
as restrictive for select to anon, authenticated
using (
  author_id = (select auth.uid())
  or public.is_admin()
  or (
    not public.has_block_between((select auth.uid()), author_id)
    and exists (
      select 1 from public.questions parent
      where parent.id = answers.question_id
        and parent.status = 'approved'
        and parent.deleted_at is null
        and not public.has_block_between((select auth.uid()), parent.author_id)
    )
  )
);
