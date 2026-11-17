-- Internal QA accounts stay usable, but all presence and contact settings remain private.

update public.user_settings settings
set profile_visibility = 'none',
    show_online_status = false,
    show_read_receipts = false,
    message_permission = 'nobody',
    updated_at = now()
from public.profiles profile
where settings.user_id = profile.user_id
  and profile.is_internal_test_account = true;
