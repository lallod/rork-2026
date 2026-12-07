-- Track real beta launch invites without creating fake profiles or fake public activity.

create table if not exists public.beta_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  invite_code text not null unique,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid references public.profiles(user_id) on delete set null,
  accepted_by uuid references public.profiles(user_id) on delete set null,
  invited_at timestamptz not null default now(),
  accepted_at timestamptz,
  expires_at timestamptz,
  note text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint beta_invites_email_format check (position('@' in email) > 1)
);

create unique index if not exists beta_invites_email_unique_idx
  on public.beta_invites (lower(email));

create index if not exists beta_invites_status_idx
  on public.beta_invites (status, invited_at desc);

create or replace function public.set_beta_invites_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  new.email = lower(trim(new.email));
  new.invite_code = upper(trim(new.invite_code));
  if new.status = 'accepted' and new.accepted_at is null then
    new.accepted_at = now();
  end if;
  return new;
end;
$$;

drop trigger if exists beta_invites_set_updated_at on public.beta_invites;
create trigger beta_invites_set_updated_at
before insert or update on public.beta_invites
for each row
execute function public.set_beta_invites_updated_at();

alter table public.beta_invites enable row level security;

drop policy if exists "beta_invites_admin_select" on public.beta_invites;
create policy "beta_invites_admin_select" on public.beta_invites
for select using (public.is_admin());

drop policy if exists "beta_invites_admin_insert" on public.beta_invites;
create policy "beta_invites_admin_insert" on public.beta_invites
for insert with check (public.is_admin());

drop policy if exists "beta_invites_admin_update" on public.beta_invites;
create policy "beta_invites_admin_update" on public.beta_invites
for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "beta_invites_user_read_own" on public.beta_invites;
create policy "beta_invites_user_read_own" on public.beta_invites
for select using (
  accepted_by = auth.uid()
  or lower(email) = lower(coalesce((auth.jwt() ->> 'email'), ''))
);
