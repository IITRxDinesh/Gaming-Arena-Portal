-- =====================================================================
-- Migration 002 — check-in
-- Run after 001_init.sql. Lets a booking's owner confirm they showed up,
-- which stops release_no_shows() from reclaiming the slot.
-- =====================================================================

create or replace function check_in(
  p_booking_id uuid,
  p_user_id    uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update bookings
  set checked_in = true
  where id = p_booking_id
    and user_id = p_user_id
    and status = 'confirmed'
    and now() < slot_end;

  if not found then
    raise exception 'CHECKIN_FAILED';
  end if;
end;
$$;

grant execute on function check_in(uuid, uuid) to authenticated;
