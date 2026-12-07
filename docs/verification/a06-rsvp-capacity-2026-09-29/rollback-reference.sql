-- Reference only. Not executed or authorized by candidate preparation.
-- Removing this guard restores AI RSVP overbooking. No attendee rows are deleted.
drop trigger synthetic_event_rsvps_capacity_guard on public.beta_synthetic_activity_interactions;
drop function public.guard_synthetic_event_rsvp_capacity();
