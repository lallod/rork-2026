-- Inactive C03 candidate. Install storage.sql, catalog.sql and operations.sql
-- atomically, before deploying the matching Edge functions and admin client.
create schema c03_data_edits;
revoke all on schema c03_data_edits from public, anon, authenticated, service_role;

create table c03_data_edits.receipts (
  actor_id uuid not null,
  request_id uuid not null,
  operation text not null check (operation in ('master','profile','content')),
  request_hash bytea check (octet_length(request_hash) = 32),
  receipt jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (actor_id, request_id)
);
alter table c03_data_edits.receipts enable row level security;
revoke all on c03_data_edits.receipts from public, anon, authenticated, service_role;
