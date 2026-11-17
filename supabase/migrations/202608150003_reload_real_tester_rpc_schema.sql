-- Make the newly added admin RPCs visible to PostgREST immediately.

notify pgrst, 'reload schema';
