// Operating window (local time). Adjust to your building's hours.
export const OPEN_HOUR = 9
export const CLOSE_HOUR = 21

// Generate the slot-start Date objects for a resource on a given local date,
// stepping by that game's slot length. A slot must fully fit before close.
export function generateSlots(dateStr, slotMinutes) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const stepMs = slotMinutes * 60000
  const close = new Date(y, m - 1, d, CLOSE_HOUR, 0, 0, 0).getTime()
  const slots = []
  let cursor = new Date(y, m - 1, d, OPEN_HOUR, 0, 0, 0)
  while (cursor.getTime() + stepMs <= close) {
    slots.push(new Date(cursor))
    cursor = new Date(cursor.getTime() + stepMs)
  }
  return slots
}

export function fmtTime(date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
}

export function fmtDay(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
}

export function todayStr() {
  return toDateStr(new Date())
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() + n)
  return toDateStr(dt)
}

function toDateStr(dt) {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

// Day bounds as ISO for querying bookings within a local calendar day.
export function dayBoundsISO(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const start = new Date(y, m - 1, d, 0, 0, 0, 0)
  const end = new Date(y, m - 1, d, 23, 59, 59, 999)
  return { startISO: start.toISOString(), endISO: end.toISOString() }
}
