-- Use the existing service-only invoker guard at the older status boundary too.
-- Direct member status changes remain denied; the owner-checked definer RPC
-- may move its locked service graph back to pending review.
drop trigger if exists moderation_status_admin_owned_guard on public.service_providers;
create trigger moderation_status_admin_owned_guard
before update of status on public.service_providers for each row
execute function public.guard_service_content_member_authority();

drop trigger if exists moderation_status_admin_owned_guard on public.services;
create trigger moderation_status_admin_owned_guard
before update of status on public.services for each row
execute function public.guard_service_content_member_authority();

drop trigger if exists moderation_status_admin_owned_guard on public.service_offerings;
create trigger moderation_status_admin_owned_guard
before update of status on public.service_offerings for each row
execute function public.guard_service_content_member_authority();
