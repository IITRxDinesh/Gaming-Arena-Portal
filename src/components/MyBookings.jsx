import { useEffect, useState } from 'react'
import { getMyBookings, cancelBooking, checkIn, messageFor } from '../lib/api'
import { fmtTime } from '../lib/slots'
import { gameColor } from '../lib/games'

export default function MyBookings({ profile, dataVersion, onToast, onChanged, onBack }) {
  const [rows, setRows] = useState(null)
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    let alive = true
    getMyBookings(profile.id)
      .then((r) => alive && setRows(r))
      .catch(() => alive && setRows([]))
    return () => { alive = false }
  }, [profile.id, dataVersion])

  async function doCancel(id) {
    setBusy(id)
    try {
      await cancelBooking(id, profile.id)
      onToast({ type: 'ok', text: 'Booking cancelled.' })
      onChanged()
    } catch (e) {
      onToast({ type: 'error', text: messageFor(e) })
    } finally {
      setBusy(null)
    }
  }

  async function doCheckIn(id) {
    setBusy(id)
    try {
      await checkIn(id, profile.id)
      onToast({ type: 'ok', text: "Checked in — you're good to play." })
      onChanged()
    } catch (e) {
      onToast({ type: 'error', text: messageFor(e) })
    } finally {
      setBusy(null)
    }
  }

  const now = Date.now()

  function state(b) {
    if (b.status === 'cancelled') return 'cancelled'
    if (b.status === 'no_show') return 'no_show'
    const start = new Date(b.slot_start).getTime()
    const end = new Date(b.slot_end).getTime()
    if (now >= end || b.status === 'completed') return 'done'
    if (now >= start) return 'live'
    return 'upcoming'
  }

  return (
    <div>
      <button className="back" onClick={onBack}>← All floors</button>
      <p className="eyebrow">Your slots</p>
      <h1 className="h1">My bookings</h1>
      <p className="sub">Check in when you arrive, or cancel to free the slot for someone else.</p>

      {!rows && <div className="empty">Loading…</div>}
      {rows && rows.length === 0 && <div className="empty">No bookings yet. Grab a slot from a floor.</div>}

      {rows?.map((b) => {
        const s = state(b)
        const r = b.resources
        return (
          <div className="booking" key={b.id}>
            <span className="game-dot" style={{ background: gameColor(r?.game_code) }} />
            <div>
              <div className="when">
                {fmtTime(new Date(b.slot_start))}–{fmtTime(new Date(b.slot_end))}
              </div>
              <div className="where">
                Floor {r?.floor} · {r?.game_types?.display_name} · {r?.unit_label}
              </div>
            </div>
            <div className="spacer" />
            {s === 'live' && !b.checked_in && (
              <button className="btn primary small" disabled={busy === b.id} onClick={() => doCheckIn(b.id)}>
                I'm here
              </button>
            )}
            {(s === 'upcoming' || s === 'live') ? (
              <button className="btn danger small" disabled={busy === b.id} onClick={() => doCancel(b.id)}>
                Cancel
              </button>
            ) : (
              <span className={`pill ${s}`}>{s.replace('_', ' ')}</span>
            )}
          </div>
        )
      })}
    </div>
  )
}
