import { supabase } from '../supabaseClient'
import { dayBoundsISO } from './slots'

// Friendly messages for the typed errors raised by the SQL functions.
export const ERROR_MESSAGES = {
  SLOT_TAKEN:               'Just taken — pick another open slot.',
  ALREADY_HAS_LIVE_BOOKING: 'Finish or cancel your current booking first.',
  DAILY_CAP_REACHED:        "You've hit today's booking limit.",
  SLOT_IN_PAST:             'That slot has already started.',
  BEYOND_HORIZON:           'You can only book today and tomorrow.',
  RESOURCE_UNAVAILABLE:     'That spot is out of service.',
  RESOURCE_NOT_FOUND:       'That spot no longer exists.',
  CHECKIN_FAILED:           "Couldn't check in — the slot may have ended.",
  BOOKING_NOT_FOUND:        "Couldn't find that booking.",
}

export function messageFor(error) {
  const raw = error?.message ?? ''
  const key = Object.keys(ERROR_MESSAGES).find((k) => raw.includes(k))
  return key ? ERROR_MESSAGES[key] : 'Something went wrong. Try again.'
}

// First-login: ensure a public.users row and return our internal profile.
export async function ensureProfile(authUser) {
  await supabase
    .from('users')
    .upsert(
      {
        sso_subject: authUser.id,
        email: authUser.email,
        name: authUser.user_metadata?.full_name || authUser.email,
      },
      { onConflict: 'sso_subject', ignoreDuplicates: true },
    )

  const { data, error } = await supabase
    .from('users')
    .select('*')
    .eq('sso_subject', authUser.id)
    .single()

  if (error) throw error
  return data
}

// Home screen: each floor with a live free-now count.
export async function getFloors() {
  const nowISO = new Date().toISOString()

  const { data: resources, error: rErr } = await supabase
    .from('resources')
    .select('id, floor, status')
  if (rErr) throw rErr

  const { data: busy, error: bErr } = await supabase
    .from('bookings')
    .select('resource_id')
    .eq('status', 'confirmed')
    .lte('slot_start', nowISO)
    .gt('slot_end', nowISO)
  if (bErr) throw bErr

  const busyIds = new Set(busy.map((b) => b.resource_id))
  const byFloor = {}
  for (const r of resources) {
    if (!byFloor[r.floor]) byFloor[r.floor] = { floor: r.floor, total: 0, freeNow: 0 }
    byFloor[r.floor].total += 1
    if (r.status === 'active' && !busyIds.has(r.id)) byFloor[r.floor].freeNow += 1
  }
  return Object.values(byFloor).sort((a, b) => a.floor - b.floor)
}

// A floor's resources (with game info) + that day's confirmed bookings.
export async function getFloorData(floor, dateStr) {
  // Lazy no-show release so freed slots show up before we read them.
  await supabase.rpc('release_no_shows')

  const { data: resources, error: rErr } = await supabase
    .from('resources')
    .select('id, floor, game_code, unit_label, status, game_types(display_name, slot_minutes)')
    .eq('floor', floor)
  if (rErr) throw rErr

  const ids = resources.map((r) => r.id)
  const { startISO, endISO } = dayBoundsISO(dateStr)

  let bookings = []
  if (ids.length) {
    const { data, error } = await supabase
      .from('bookings')
      .select('id, resource_id, user_id, slot_start, slot_end, checked_in')
      .in('resource_id', ids)
      .eq('status', 'confirmed')
      .gte('slot_start', startISO)
      .lte('slot_start', endISO)
    if (error) throw error
    bookings = data
  }
  return { resources, bookings }
}

export async function getMyBookings(userId) {
  const { data, error } = await supabase
    .from('bookings')
    .select('id, slot_start, slot_end, status, checked_in, resources(floor, game_code, unit_label, game_types(display_name))')
    .eq('user_id', userId)
    .order('slot_start', { ascending: false })
    .limit(50)
  if (error) throw error
  return data
}

// --- writes (all go through the SQL functions) ---

export async function bookSlot(userId, resourceId, startISO) {
  const { data, error } = await supabase.rpc('book_slot', {
    p_user_id: userId,
    p_resource_id: resourceId,
    p_slot_start: startISO,
  })
  if (error) throw error
  return data
}

export async function cancelBooking(bookingId, userId) {
  const { error } = await supabase.rpc('cancel_booking', {
    p_booking_id: bookingId,
    p_user_id: userId,
  })
  if (error) throw error
}

export async function checkIn(bookingId, userId) {
  const { error } = await supabase.rpc('check_in', {
    p_booking_id: bookingId,
    p_user_id: userId,
  })
  if (error) throw error
}

export async function joinWaitlist(userId, resourceId, startISO) {
  const { error } = await supabase
    .from('waitlist')
    .insert({ user_id: userId, resource_id: resourceId, slot_start: startISO })
  if (error) throw error
}
