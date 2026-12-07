-- Reference only. Remove this migration ledger entry only when it still matches
-- the exact applied package. Never delete storage rows or unrelated policies.
drop policy storage_report_media_list_own on storage.objects;
