create table if not exists public.synthetic_user_batches (
  id uuid primary key default gen_random_uuid(),
  created_by_admin_id uuid references public.profiles(user_id) on delete set null,
  source text not null,
  status text not null default 'draft',
  candidate_count integer not null default 0,
  created_count integer not null default 0,
  error_count integer not null default 0,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  hidden_at timestamptz,
  constraint synthetic_user_batches_status_check check (status in ('draft', 'preflight_ready', 'created_hidden', 'hidden', 'failed'))
);

alter table public.synthetic_user_batches enable row level security;

drop policy if exists "synthetic_user_batches_admin_select" on public.synthetic_user_batches;
create policy "synthetic_user_batches_admin_select" on public.synthetic_user_batches
for select using (public.is_admin());

drop policy if exists "synthetic_user_batches_admin_insert" on public.synthetic_user_batches;
create policy "synthetic_user_batches_admin_insert" on public.synthetic_user_batches
for insert with check (public.is_admin());

drop policy if exists "synthetic_user_batches_admin_update" on public.synthetic_user_batches;
create policy "synthetic_user_batches_admin_update" on public.synthetic_user_batches
for update using (public.is_admin()) with check (public.is_admin());

create index if not exists synthetic_user_batches_status_created_idx
  on public.synthetic_user_batches(status, created_at desc);

create index if not exists synthetic_user_batches_admin_created_idx
  on public.synthetic_user_batches(created_by_admin_id, created_at desc);

create index if not exists profiles_synthetic_batch_lookup_idx
  on public.profiles(synthetic_batch_id, status, created_at desc)
  where is_synthetic_user = true and deleted_at is null;
