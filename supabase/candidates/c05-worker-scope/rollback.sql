-- Restore the previous verified worker bundles before removing these two RPCs.
-- No CASCADE: unexpected dependencies must stop rollback instead of being removed.
drop function if exists public.service_claim_account_deletion_scoped(uuid);
drop function if exists public.service_claim_media_deletion_scoped(uuid);
