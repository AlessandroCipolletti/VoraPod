import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { createEpisode, deleteEpisode, listEpisodes, logout, wipeDatabase } from '../lib/api'
import { formatWhen } from '../lib/audio'
import type { Episode } from '../lib/types'

export function HomePage({ onLock }: { onLock: () => void }) {
  const navigate = useNavigate()
  const [episodes, setEpisodes] = useState<Episode[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [wipeStep, setWipeStep] = useState<0 | 1 | 2>(0)
  const [pendingDelete, setPendingDelete] = useState<Episode | null>(null)

  async function refresh() {
    const data = await listEpisodes()
    setEpisodes(data.episodes)
  }

  useEffect(() => {
    refresh().catch((err: Error) => setError(err.message))
  }, [])

  async function create() {
    setBusy(true)
    setError('')
    try {
      const episode = await createEpisode()
      navigate(`/episodes/${episode.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create an episode')
    } finally {
      setBusy(false)
    }
  }

  async function remove(episode: Episode) {
    setBusy(true)
    setError('')
    try {
      await deleteEpisode(episode.id)
      setPendingDelete(null)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the episode')
    } finally {
      setBusy(false)
    }
  }

  async function wipe() {
    setBusy(true)
    setError('')
    try {
      await wipeDatabase()
      setWipeStep(0)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the database')
    } finally {
      setBusy(false)
    }
  }

  async function lock() {
    await logout()
    onLock()
  }

  return (
    <main className="shell">
      <header className="topbar">
        <Link to="/" className="brand">
          VoraPod
        </Link>
        <div className="topbar-actions">
          <button className="btn ghost small danger-quiet" type="button" disabled={busy} onClick={() => setWipeStep(1)}>
            Delete database
          </button>
          <button className="btn ghost small" type="button" onClick={() => void lock()}>
            Lock
          </button>
        </div>
      </header>
      <div className="page-head">
        <div>
          <p className="eyebrow">Episodes</p>
          <h1>Pick up a draft, or start a new one.</h1>
        </div>
        <button className="btn primary" type="button" disabled={busy} onClick={() => void create()}>
          New episode
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {episodes === null ? <p className="muted">Loading episodes…</p> : null}
      {episodes?.length === 0 ? <p className="muted">No episodes yet.</p> : null}
      <ul className="episode-list">
        {episodes?.map((episode) => (
          <li key={episode.id}>
            <Link to={`/episodes/${episode.id}`}>
              <span>
                <strong>{episode.title || 'Untitled episode'}</strong>
                <em className="muted">Updated {formatWhen(episode.updatedAt)}</em>
              </span>
              <b className={`badge ${episode.status}`}>{episode.status}</b>
            </Link>
            <button className="btn danger small" type="button" onClick={() => setPendingDelete(episode)}>
              Delete
            </button>
          </li>
        ))}
      </ul>
      {pendingDelete ? (
        <ConfirmDialog
          title="Delete this episode?"
          body={
            pendingDelete.status === 'published'
              ? 'The episode and its files will be removed from this installation. The YouTube video will stay online.'
              : 'The episode, its script, and its audio files will be removed from this installation.'
          }
          confirmLabel="Delete episode"
          busy={busy}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void remove(pendingDelete)}
        />
      ) : null}
      {wipeStep === 1 || wipeStep === 2 ? (
        <WipeDialog
          step={wipeStep}
          busy={busy}
          onCancel={() => setWipeStep(0)}
          onContinue={() => setWipeStep(2)}
          onConfirm={() => void wipe()}
        />
      ) : null}
    </main>
  )
}

function WipeDialog({
  step,
  busy,
  onCancel,
  onContinue,
  onConfirm,
}: {
  step: 1 | 2
  busy: boolean
  onCancel: () => void
  onContinue: () => void
  onConfirm: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
  }, [step])

  useEffect(() => {
    function blockEnter(event: KeyboardEvent) {
      if (event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
      }
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', blockEnter, true)
    return () => window.removeEventListener('keydown', blockEnter, true)
  }, [onCancel])

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div
        className="card modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wipe-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id="wipe-title">{step === 1 ? 'Delete the whole database?' : 'Delete everything?'}</h2>
        <p>
          {step === 1
            ? 'This removes every episode, script, recording, and image stored in this installation.'
            : 'This cannot be undone. Videos already published on YouTube stay online.'}
        </p>
        <div className="asset-actions">
          <button ref={cancelRef} className="btn" type="button" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          {step === 1 ? (
            <button className="btn danger solid" type="button" disabled={busy} onClick={onContinue}>
              Continue
            </button>
          ) : (
            <button className="btn danger solid" type="button" disabled={busy} onClick={onConfirm}>
              {busy ? 'Deleting…' : 'Delete database'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
