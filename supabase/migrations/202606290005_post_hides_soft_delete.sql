alter table public.post_hides
  add column if not exists deleted_at timestamptz;

create index if not exists post_hides_deleted_at_idx on public.post_hides(deleted_at);
