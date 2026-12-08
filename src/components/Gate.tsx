import { FormEvent, useState } from 'react'
import { login } from '../lib/api'

export function Gate({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await login(password)
      onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlock')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="gate">
      <form className="card gate-card" onSubmit={submit}>
        <p className="eyebrow">VoraPod</p>
        <h1>Password</h1>
        <label className="field">
          <span className="sr">Password</span>
          <input
            type="password"
            autoFocus
            autoComplete="current-password"
            placeholder="Password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error ? <p className="error">{error}</p> : null}
        <button className="btn primary" type="submit" disabled={busy || password.length === 0}>
          {busy ? 'Checking…' : 'Continue'}
        </button>
      </form>
    </main>
  )
}
