import { useEffect, useState } from 'react'
import { getFloors } from '../lib/api'

export default function FloorList({ onPick }) {
  const [floors, setFloors] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let alive = true
    getFloors()
      .then((f) => alive && setFloors(f))
      .catch((e) => alive && setError(e.message))
    return () => { alive = false }
  }, [])

  return (
    <div>
      <p className="eyebrow">Pick a floor</p>
      <h1 className="h1">Where do you want to play?</h1>
      <p className="sub">Live count of what's open right now.</p>

      {error && <div className="empty">Couldn't load floors: {error}</div>}
      {!floors && !error && <div className="empty">Loading floors…</div>}

      <div className="floor-grid">
        {floors?.map((f) => (
          <button key={f.floor} className="floor-card" onClick={() => onPick(f.floor)}>
            <span className="num">
              {f.floor}
              <small>FLOOR</small>
            </span>
            <span className="freecount">
              {f.freeNow > 0 && <span className="pulse" />}
              <b>{f.freeNow}</b>&nbsp;of {f.total} free now
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
