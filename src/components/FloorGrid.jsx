import { useEffect, useMemo, useState } from 'react'
import { getFloorData, bookSlot, joinWaitlist, messageFor } from '../lib/api'
import { generateSlots, fmtTime, fmtDay, todayStr, addDays } from '../lib/slots'
import { GAME_ORDER, gameColor } from '../lib/games'

export default function FloorGrid({ floor, profile, liveBooking, dataVersion, onToast, onChanged, onBack }) {
  const [dateStr, setDateStr] = useState(todayStr())
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [pending, setPending] = useState(null) // resourceId|startISO being submitted

  useEffect(() => {
    let alive = true
    setData(null)
    getFloorData(floor, dateStr)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message))
    return () => { alive = false }
  }, [floor, dateStr, dataVersion])

  const tomorrow = addDays(todayStr(), 1)

  const rows = useMemo(() => {
    if (!data) return []
    return [...data.resources].sort(
      (a, b) => GAME_ORDER.indexOf(a.game_code) - GAME_ORDER.indexOf(b.game_code),
    )
  }, [data])

  async function book(resource, slotDate) {
    const startISO = slotDate.toISOString()
    setPending(resource.id + startISO)
    try {
      await bookSlot(profile.id, resource.id, startISO)
      onToast({ type: 'ok', text: `Booked ${resource.game_types.display_name} · ${fmtTime(slotDate)}` })
      onChanged()
    } catch (e) {
      onToast({ type: 'error', text: messageFor(e) })
    } finally {
      setPending(null)
    }
  }

  async function waitlist(resource, slotDate) {
    try {
      await joinWaitlist(profile.id, resource.id, slotDate.toISOString())
      onToast({ type: 'ok', text: 'Added to the waitlist — we\'ll grab it if it frees up.' })
    } catch {
      onToast({ type: 'error', text: 'Already on the waitlist for that slot.' })
    }
  }

  return (
    <div>
      <button className="back" onClick={onBack}>← All floors</button>
      <p className="eyebrow">Floor {floor}</p>
      <h1 className="h1">What's open</h1>

      <div className="daytoggle">
        <button className={dateStr === todayStr() ? 'active' : ''} onClick={() => setDateStr(todayStr())}>
          Today
        </button>
        <button className={dateStr === tomorrow ? 'active' : ''} onClick={() => setDateStr(tomorrow)}>
          Tomorrow
        </button>
      </div>

      <div className="legend">
        <span><i style={{ background: 'var(--free)' }} />Free</span>
        <span><i style={{ background: 'var(--mine)' }} />Yours</span>
        <span><i style={{ background: 'var(--busy)' }} />Booked</span>
      </div>

      {liveBooking && (
        <div className="hint">
          You already hold a slot ({fmtTime(new Date(liveBooking.slot_start))}). Finish or cancel it
          before booking another.
        </div>
      )}

      {error && <div className="empty">Couldn't load this floor: {error}</div>}
      {!data && !error && <div className="empty">Loading {fmtDay(dateStr)}…</div>}

      {rows.map((r) => (
        <ResourceRow
          key={r.id}
          resource={r}
          bookings={data.bookings.filter((b) => b.resource_id === r.id)}
          dateStr={dateStr}
          myId={profile.id}
          canBook={!liveBooking}
          pending={pending}
          onBook={book}
          onWaitlist={waitlist}
        />
      ))}
    </div>
  )
}

function ResourceRow({ resource, bookings, dateStr, myId, canBook, pending, onBook, onWaitlist }) {
  const color = gameColor(resource.game_code)
  const oos = resource.status !== 'active'
  const len = resource.game_types.slot_minutes
  const slots = oos ? [] : generateSlots(dateStr, len)
  const now = Date.now()

  const bookingAt = (slotDate) =>
    bookings.find((b) => new Date(b.slot_start).getTime() === slotDate.getTime())

  return (
    <div className="resource">
      <div className="resource-head">
        <span className="game-dot" style={{ background: color }} />
        <span className="resource-name">{resource.game_types.display_name}</span>
        <span className="resource-sub">{resource.unit_label} · {len}m</span>
      </div>

      {oos ? (
        <div className="oos">Out of service</div>
      ) : (
        <div className="slots">
          {slots.map((slotDate) => {
            const past = slotDate.getTime() <= now
            if (past) return null
            const booking = bookingAt(slotDate)
            const key = resource.id + slotDate.toISOString()
            const isPending = pending === key

            if (booking) {
              const mine = booking.user_id === myId
              return (
                <button
                  key={key}
                  className={`slot ${mine ? 'mine' : 'taken'}`}
                  disabled={mine}
                  onClick={mine ? undefined : () => onWaitlist(resource, slotDate)}
                  title={mine ? 'Your booking' : 'Booked — tap to join the waitlist'}
                >
                  {fmtTime(slotDate)}
                  <span className="tag">{mine ? 'YOURS' : 'BOOKED'}</span>
                </button>
              )
            }

            return (
              <button
                key={key}
                className={`slot ${isPending ? 'loading' : ''}`}
                disabled={!canBook || isPending}
                onClick={() => onBook(resource, slotDate)}
                title={canBook ? 'Tap to book' : 'Finish your current booking first'}
              >
                {fmtTime(slotDate)}
                <span className="tag">{isPending ? '…' : 'OPEN'}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
