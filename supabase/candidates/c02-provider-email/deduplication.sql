-- Inactive candidate only. No migration, public RPC, login role or grants.
begin;
create schema email_delivery_private;
revoke all on schema email_delivery_private from public;

create table email_delivery_private.events (
  scope_hash text not null check (scope_hash ~ '^[a-f0-9]{64}$'),
  event_hash text not null check (event_hash ~ '^[a-f0-9]{64}$'),
  payload_hash text not null check (payload_hash ~ '^[a-f0-9]{64}$'),
  content_hash text not null check (content_hash ~ '^[a-f0-9]{64}$'),
  purposes jsonb not null check (jsonb_typeof(purposes) = 'array' and jsonb_array_length(purposes) between 1 and 2),
  created_at timestamptz not null default clock_timestamp(),
  primary key (scope_hash, event_hash)
);
create table email_delivery_private.attempts (
  scope_hash text not null,
  event_hash text not null,
  purpose text not null check (purpose in ('account-email','current-email','new-email','previous-email')),
  claim_hash text not null check (claim_hash ~ '^[a-f0-9]{64}$'),
  state text not null check (state in ('in_flight','uncertain','accepted')),
  receipt_hash text check (receipt_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (scope_hash, event_hash, purpose),
  foreign key (scope_hash, event_hash) references email_delivery_private.events,
  check ((state = 'accepted') = (receipt_hash is not null))
);
alter table email_delivery_private.events enable row level security;
alter table email_delivery_private.attempts enable row level security;
revoke all on all tables in schema email_delivery_private from public;

create function email_delivery_private.claim(
  p_scope text, p_event text, p_payload text, p_content text,
  p_purposes jsonb, p_purpose text, p_claim text
) returns text language plpgsql security invoker set search_path = pg_catalog as $$
declare e email_delivery_private.events%rowtype; a email_delivery_private.attempts%rowtype; inserted boolean;
begin
  if p_scope is null or p_scope !~ '^[a-f0-9]{64}$' or p_event is null or p_event !~ '^[a-f0-9]{64}$'
    or p_payload is null or p_payload !~ '^[a-f0-9]{64}$' or p_content is null or p_content !~ '^[a-f0-9]{64}$'
    or p_claim is null or p_claim !~ '^[a-f0-9]{64}$' or p_purpose is null or p_purposes is null
    or jsonb_typeof(p_purposes) <> 'array' then return 'INVALID'; end if;
  if not (p_purposes = '["account-email"]'::jsonb or p_purposes = '["new-email"]'::jsonb
    or p_purposes = '["previous-email"]'::jsonb or p_purposes = '["current-email","new-email"]'::jsonb)
    or not p_purposes @> jsonb_build_array(p_purpose) then return 'INVALID'; end if;

  insert into email_delivery_private.events(scope_hash,event_hash,payload_hash,content_hash,purposes)
    values(p_scope,p_event,p_payload,p_content,p_purposes) on conflict do nothing;
  -- A second statement sees a committed contender under READ COMMITTED.
  select * into strict e from email_delivery_private.events
    where scope_hash=p_scope and event_hash=p_event for update;
  if e.payload_hash <> p_payload or e.content_hash <> p_content or e.purposes <> p_purposes then
    return 'CONFLICT';
  end if;
  insert into email_delivery_private.attempts(scope_hash,event_hash,purpose,claim_hash,state)
    values(p_scope,p_event,p_purpose,p_claim,'in_flight') on conflict do nothing returning true into inserted;
  if inserted then return 'RESERVED'; end if;
  select * into strict a from email_delivery_private.attempts
    where scope_hash=p_scope and event_hash=p_event and purpose=p_purpose;
  return case when a.state='accepted' then 'ALREADY_ACCEPTED' else 'UNRESOLVED' end;
end $$;

create function email_delivery_private.finish(
  p_scope text, p_event text, p_purpose text, p_claim text, p_receipt text
) returns text language plpgsql security invoker set search_path = pg_catalog as $$
declare a email_delivery_private.attempts%rowtype;
begin
  if p_claim is null or p_claim !~ '^[a-f0-9]{64}$'
    or (p_receipt is not null and p_receipt !~ '^[a-f0-9]{64}$') then return 'INVALID'; end if;
  select * into a from email_delivery_private.attempts
    where scope_hash=p_scope and event_hash=p_event and purpose=p_purpose for update;
  if not found or a.claim_hash <> p_claim then return 'INVALID'; end if;
  if a.state='accepted' then
    return case when p_receipt is null or p_receipt=a.receipt_hash then 'ALREADY_ACCEPTED' else 'CONFLICT' end;
  end if;
  update email_delivery_private.attempts set state=case when p_receipt is null then 'uncertain' else 'accepted' end,
    receipt_hash=p_receipt, updated_at=clock_timestamp()
    where scope_hash=p_scope and event_hash=p_event and purpose=p_purpose;
  return case when p_receipt is null then 'UNRESOLVED' else 'ACCEPTED' end;
end $$;
revoke all on all functions in schema email_delivery_private from public;
commit;
