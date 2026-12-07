-- Reference only; not executed or authorized by candidate preparation.
-- Reverting restores the two-step identity bypass. Do not erase stored timestamps.
drop trigger profiles_identity_completion_guard on public.profiles;
drop function public.guard_member_identity_completion();
