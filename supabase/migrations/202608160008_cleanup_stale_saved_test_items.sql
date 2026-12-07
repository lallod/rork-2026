-- Remove saved-item edges that no longer point to eligible public production
-- content. The shared cleanup also closes stale moderation references.

select public.cleanup_saved_items_and_moderation_targets();
