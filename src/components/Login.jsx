import { useState } from 'react'
import { supabase } from '../supabaseClient'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function handleContinue() {
    setError(null)
    if (!email || !password) {
      setError('Enter an email and a password.')
      return
    }
    setBusy(true)
    try {
      // Returning user: sign in.
      const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password })
      if (signInErr) {
        // New user: create the account. Works instantly because email
        // confirmation is turned off in Supabase.
        const { error: signUpErr } = await supabase.auth.signUp({ email, password })
        if (signUpErr) {
          setError(signUpErr.message)
          return
        }
      }
      // On success the session is set and App.jsx takes over automatically.
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const inputStyle = {
    width: '100%',
    maxWidth: 320,
    padding: '12px 14px',
    marginBottom: 10,
    background: 'var(--surface)',
    border: '1px solid var(--line)',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--ink)',
    fontFamily: 'var(--body)',
    fontSize: 15,
  }

  return (
    <div className="login">
      <div className="brand" style={{ fontSize: 15, marginBottom: 8 }}>
        <span className="dot" /> ARENA
      </div>
      <h1 className="h1">Book the games floor.</h1>
      <p className="lead">
        See what's free across floors 3, 4, 5 and 11 — pool, table tennis, foosball,
        PlayStation, carrom and chess. One tap to claim a slot.
      </p>

      <input
        style={inputStyle}
        type="email"
        placeholder="you@meesho.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        autoComplete="email"
      />
      <input
        style={inputStyle}
        type="password"
        placeholder="Pick a password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && handleContinue()}
        autoComplete="current-password"
      />

      {error && (
        <p style={{ color: 'var(--danger)', fontSize: 13, margin: '2px 0 10px' }}>{error}</p>
      )}

      <button className="btn primary" disabled={busy} onClick={handleContinue}>
        {busy ? 'One sec…' : 'Continue'}
      </button>

      <p className="lead" style={{ fontSize: 12, marginTop: 14 }}>
        New here? Just type any email and password — your account is created automatically.
      </p>
    </div>
  )
}
