import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabaseClient'
import { ensureProfile } from './lib/api'
import Login from './components/Login'
import FloorList from './components/FloorList'
import FloorGrid from './components/FloorGrid'
import MyBookings from './components/MyBookings'
import Toast from './components/Toast'

export default function App() {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [authReady, setAuthReady] = useState(false)

  const [view, setView] = useState('floors') // 'floors' | 'floor' | 'mine'
  const [floor, setFloor] = useState(null)
  const [liveBooking, setLiveBooking] = useState(null)
  const [dataVersion, setDataVersion] = useState(0)
  const [toast, setToast] = useState(null)

  const bump = useCallback(() => setDataVersion((v) => v + 1), [])

  // --- auth ---
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setAuthReady(true)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  // --- profile provisioning on first login ---
  useEffect(() => {
    if (!session?.user) { setProfile(null); return }
    let alive = true
    ensureProfile(session.user)
      .then((p) => alive && setProfile(p))
      .catch((e) => alive && setToast({ type: 'error', text: 'Profile error: ' + e.message }))
    return () => { alive = false }
  }, [session])

  // --- live-booking check (drives the "one at a time" UI) ---
  useEffect(() => {
    if (!profile) return
    let alive = true
    supabase
      .from('bookings')
      .select('id, slot_start, slot_end')
      .eq('user_id', profile.id)
      .eq('status', 'confirmed')
      .gt('slot_end', new Date().toISOString())
      .order('slot_start', { ascending: true })
      .limit(1)
      .then(({ data }) => { if (alive) setLiveBooking(data?.[0] ?? null) })
    return () => { alive = false }
  }, [profile, dataVersion])

  // --- realtime: any booking change refreshes everything ---
  useEffect(() => {
    if (!profile) return
    const ch = supabase
      .channel('bookings-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => bump())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [profile, bump])

  if (!authReady) return null
  if (!session) return <Login />
  if (!profile) return <div className="app"><div className="empty">Setting up your account…</div></div>

  return (
    <div className="app">
      <div className="topbar">
        <div className="brand" onClick={() => setView('floors')} style={{ cursor: 'pointer' }}>
          <span className="dot" /> ARENA
        </div>
        <div>
          <button className={`navlink ${view === 'mine' ? 'active' : ''}`} onClick={() => setView('mine')}>
            My bookings
          </button>
          <button className="navlink" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </div>

      {view === 'floors' && (
        <FloorList onPick={(f) => { setFloor(f); setView('floor') }} />
      )}

      {view === 'floor' && (
        <FloorGrid
          floor={floor}
          profile={profile}
          liveBooking={liveBooking}
          dataVersion={dataVersion}
          onToast={setToast}
          onChanged={bump}
          onBack={() => setView('floors')}
        />
      )}

      {view === 'mine' && (
        <MyBookings
          profile={profile}
          dataVersion={dataVersion}
          onToast={setToast}
          onChanged={bump}
          onBack={() => setView('floors')}
        />
      )}

      <Toast toast={toast} onDone={() => setToast(null)} />
    </div>
  )
}
