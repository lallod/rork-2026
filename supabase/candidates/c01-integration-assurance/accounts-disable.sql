-- C01 reversible access disable. Keep all account records, receipts and history.
-- Does not alter the existing integration-assurance contract or provider access.
begin;
revoke all on function public.admin_record_integration_account(jsonb,jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.admin_read_integration_accounts(jsonb,integer)
  from public, anon, authenticated, service_role;
commit;
