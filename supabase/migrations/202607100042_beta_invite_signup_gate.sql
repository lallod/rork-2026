-- Optional beta invite gate for real launch-test accounts.

create or replace function public.normalize_beta_invite_code(invite_code text)
returns text
language sql
immutable
as $$
  select upper(regexp_replace(coalesce(invite_code, ''), '\s+', '', 'g'))
$$;

create or replace function public.validate_beta_invite(invite_email text, invite_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.beta_invites bi
    where lower(bi.email) = lower(trim(invite_email))
      and bi.invite_code = public.normalize_beta_invite_code(invite_code)
      and bi.status = 'pending'
      and (bi.expires_at is null or bi.expires_at > now())
  )
$$;

create or replace function public.accept_beta_invite(invite_code text)
returns public.beta_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  current_email text;
  accepted_invite public.beta_invites;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  current_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if current_email = '' then
    raise exception 'Authenticated email is required';
  end if;

  update public.beta_invites
  set
    status = 'accepted',
    accepted_by = auth.uid(),
    accepted_at = now()
  where lower(email) = current_email
    and invite_code = public.normalize_beta_invite_code(invite_code)
    and status = 'pending'
    and (expires_at is null or expires_at > now())
  returning * into accepted_invite;

  if accepted_invite.id is null then
    raise exception 'Invalid or expired beta invite';
  end if;

  return accepted_invite;
end;
$$;

grant execute on function public.validate_beta_invite(text, text) to anon, authenticated;
grant execute on function public.accept_beta_invite(text) to authenticated;
