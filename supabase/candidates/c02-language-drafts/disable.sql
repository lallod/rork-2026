-- Transaction body only. No deletion, data rewrite or cancellation of in-flight requests.
revoke all on function public.admin_language_draft_command(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.admin_language_draft_read(jsonb) from public, anon, authenticated, service_role;
notify pgrst, 'reload schema';
