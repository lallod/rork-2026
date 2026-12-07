-- Reference only. Not executed; restoring old reads would reopen known leaks.
drop policy comments_parent_read_guard on public.post_comments;
drop policy answers_block_read_guard on public.answers;
