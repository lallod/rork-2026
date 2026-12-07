-- Prepare a server-enforced invite-only gate for Supabase Auth. The function is
-- inert until selected as the Before User Created hook in Authentication > Hooks.

create or replace function public.hook_restrict_signup_to_pending_beta_invite(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  signup_email text := lower(trim(coalesce(event -> 'user' ->> 'email', '')));
  signup_code text := public.normalize_beta_invite_code(event -> 'user' -> 'user_metadata' ->> 'beta_invite_code');
begin
  if signup_email <> '' and signup_code <> '' and exists (
    select 1
    from public.beta_invites bi
    where lower(bi.email) = signup_email
      and bi.invite_code = signup_code
      and bi.status = 'pending'
      and (bi.expires_at is null or bi.expires_at > now())
  ) then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'Registration is currently limited to invited beta testers.'
    )
  );
end;
$$;

revoke all on function public.hook_restrict_signup_to_pending_beta_invite(jsonb)
  from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_restrict_signup_to_pending_beta_invite(jsonb)
  to supabase_auth_admin;

-- Retrying registration finalization must not fail after an invite was already
-- accepted by this same account.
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
    accepted_at = coalesce(accepted_at, now())
  where lower(email) = current_email
    and invite_code = public.normalize_beta_invite_code(invite_code)
    and status = 'pending'
    and (expires_at is null or expires_at > now())
  returning * into accepted_invite;

  if accepted_invite.id is null then
    select * into accepted_invite
    from public.beta_invites
    where lower(email) = current_email
      and invite_code = public.normalize_beta_invite_code(invite_code)
      and status = 'accepted'
      and accepted_by = auth.uid();
  end if;

  if accepted_invite.id is null then
    raise exception 'Invalid or expired beta invite';
  end if;

  return accepted_invite;
end;
$$;

revoke all on function public.accept_beta_invite(text) from public, anon;
grant execute on function public.accept_beta_invite(text) to authenticated;
