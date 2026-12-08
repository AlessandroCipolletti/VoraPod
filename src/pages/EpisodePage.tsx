import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { FavoritesModal } from '../components/FavoritesModal'
import { GeneratePanel } from '../components/GeneratePanel'
import { Library } from '../components/Library'
import { MicSelect, useMicrophone } from '../components/MicSelect'
import { PublishPanel, type PublishNav } from '../components/PublishPanel'
import { RecorderButton } from '../components/RecorderButton'
import { TimelineEditor } from '../components/TimelineEditor'
import {
  getEpisode,
  markReady,
  mediaUrl,
  patchEpisode,
  promoteTake,
  transcribeAsset,
  updateDuration,
  uploadAsset,
  uploadMaster,
  coverUrl,
} from '../lib/api'
import { formatClock, probeDuration } from '../lib/audio'
import { downloadBlob, encodeWav, renderTimeline, timelineDuration } from '../lib/mix'
import type { Asset, Clip, Episode, EqPreset, PendingAsset } from '../lib/types'

type DraftStep = 'script' | 'production' | 'post'

type QueuedTake = {
  id: string
  blob: Blob
  durationMs: number
  filename: string
  label: string
}

function defaultEpisodeTitle(id: number) {
  return `${id} - `
}

function signature(title: string, script: string, timeline: Clip[], preset: EqPreset) {
  return JSON.stringify({ title, script, timeline, preset })
}

function stepKey(id: number) {
  return `vorapod.draftStep.${id}`
}

function legacyStepKey(id: number) {
  return `fairpod.draftStep.${id}`
}

function readStep(id: number): DraftStep {
  let value = sessionStorage.getItem(stepKey(id))
  if (!value) {
    value = sessionStorage.getItem(legacyStepKey(id))
    if (value) {
      sessionStorage.setItem(stepKey(id), value)
      sessionStorage.removeItem(legacyStepKey(id))
    }
  }
  if (value === 'production' || value === 'post') return value
  if (value === 'edit') return 'post'
  return 'script'
}

function scrollToTop() {
  window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
}

export function EpisodePage() {
  const params = useParams()
  const episodeId = Number(params.id)
  const mic = useMicrophone()
  const [episode, setEpisode] = useState<Episode | null>(null)
  const [title, setTitle] = useState('')
  const [script, setScript] = useState('')
  const [timeline, setTimeline] = useState<Clip[]>([])
  const [preset, setPreset] = useState<EqPreset>('flat')
  const [draftStep, setDraftStep] = useState<DraftStep>(() => readStep(episodeId))
  const [error, setError] = useState('')
  const [retry, setRetry] = useState<null | { label: string; kind: 'export' } | { label: string; kind: 'transcribe'; assetId: number }>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [recording, setRecording] = useState(false)
  const [takeQueueCount, setTakeQueueCount] = useState(0)
  const [takeProcessing, setTakeProcessing] = useState(false)
  const [pendingTakes, setPendingTakes] = useState<PendingAsset[]>([])
  const [publishNav, setPublishNav] = useState<PublishNav | null>(null)
  const [favoritesOpen, setFavoritesOpen] = useState(false)
  const onPublishNavChange = useCallback((nav: PublishNav | null) => setPublishNav(nav), [])
  const saved = useRef('')
  const hold = useRef(false)
  const takeQueue = useRef<QueuedTake[]>([])
  const takeDrain = useRef(false)
  const shellRef = useRef<HTMLElement>(null)
  const chromeRef = useRef<HTMLDivElement>(null)
  const episodeRef = useRef(episode)
  episodeRef.current = episode
  const draft = useRef({ title: '', script: '', timeline: [] as Clip[], preset: 'flat' as EqPreset })
  // While takes are draining, draft.current is updated only by adopt/flush so a stale
  // React render cannot overwrite a transcript that just arrived from the server.
  if (!takeDrain.current) {
    draft.current = { title, script, timeline, preset }
  }
  const takesPending = takeProcessing || takeQueueCount > 0

  function maxTakeSeq(next: Episode | null | undefined) {
    return next?.assets.filter((asset) => asset.kind === 'take').reduce((max, asset) => Math.max(max, asset.seq), 0) ?? 0
  }

  const syncPendingTakes = useCallback((baseSeq = maxTakeSeq(episodeRef.current)) => {
    // Queue is newest-first for the UI; oldest is processed first and becomes baseSeq+1.
    const queued = takeQueue.current.length
    takeQueue.current = takeQueue.current.map((item, index) => ({
      ...item,
      label: `Take (saving) ${baseSeq + (queued - index)}`,
    }))
    setPendingTakes(
      takeQueue.current.map((item) => ({
        id: item.id,
        label: item.label,
        durationMs: item.durationMs,
      })),
    )
    setTakeQueueCount(takeQueue.current.length)
  }, [])

  const adopt = useCallback(
    (next: Episode, markSaved = false) => {
      const nextTimeline = next.timeline ?? []
      const nextPreset = next.eq?.preset ?? 'flat'
      const nextTitle = next.title?.trim() ? next.title : defaultEpisodeTitle(next.id)
      draft.current = { title: nextTitle, script: next.scriptText, timeline: nextTimeline, preset: nextPreset }
      setEpisode(next)
      setTitle(nextTitle)
      setScript(next.scriptText)
      setTimeline(nextTimeline)
      setPreset(nextPreset)
      if (takeQueue.current.length > 0) syncPendingTakes(maxTakeSeq(next))
      if (markSaved) saved.current = signature(nextTitle, next.scriptText, nextTimeline, nextPreset)
    },
    [syncPendingTakes],
  )

  function goStep(next: DraftStep) {
    setDraftStep(next)
    sessionStorage.setItem(stepKey(episodeId), next)
    scrollToTop()
  }

  useEffect(() => {
    setDraftStep(readStep(episodeId))
    scrollToTop()
  }, [episodeId])

  useEffect(() => {
    let cancel = false
    getEpisode(episodeId)
      .then((next) => {
        if (!cancel) adopt(next, true)
      })
      .catch((err: Error) => {
        if (!cancel) setError(err.message)
      })
    return () => {
      cancel = true
    }
  }, [adopt, episodeId])

  const studioSticky = Boolean(
    episode && episode.status === 'draft' && (draftStep === 'script' || draftStep === 'production'),
  )

  useEffect(() => {
    const shell = shellRef.current
    const chrome = chromeRef.current
    if (!shell || !chrome || !studioSticky) {
      shell?.style.removeProperty('--studio-chrome-h')
      return
    }
    const sync = () => {
      shell.style.setProperty('--studio-chrome-h', `${chrome.offsetHeight}px`)
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(chrome)
    return () => {
      observer.disconnect()
      shell.style.removeProperty('--studio-chrome-h')
    }
  }, [studioSticky, episode?.status])

  useEffect(() => {
    if (!episode || episode.status !== 'draft' || busy || recording || hold.current || takeDrain.current) return
    const sig = signature(title, script, timeline, preset)
    if (sig === saved.current) return
    const timer = window.setTimeout(() => {
      if (hold.current || takeDrain.current) return
      const nextTitle = title.trim() === '' ? defaultEpisodeTitle(episode.id) : title
      patchEpisode(episode.id, { title: nextTitle, scriptText: script, timeline, eq: { preset } })
        .then((next) => {
          saved.current = signature(nextTitle, script, timeline, preset)
          setTitle(next.title ?? nextTitle)
          setEpisode(next)
        })
        .catch((err: Error) => setError(err.message))
    }, 700)
    return () => window.clearTimeout(timer)
  }, [title, script, timeline, preset, busy, recording, episode, takeProcessing])

  async function flush() {
    if (!episode || episode.status !== 'draft') return
    const current = draft.current
    const nextTitle = current.title.trim() === '' ? defaultEpisodeTitle(episode.id) : current.title
    const sig = signature(nextTitle, current.script, current.timeline, current.preset)
    if (sig === saved.current) return
    const next = await patchEpisode(episode.id, {
      title: nextTitle,
      scriptText: current.script,
      timeline: current.timeline,
      eq: { preset: current.preset },
    })
    saved.current = sig
    setTitle(next.title ?? nextTitle)
    setEpisode(next)
  }

  async function withDurations(next: Episode) {
    let current = next
    for (const asset of next.assets) {
      const fresh = current.assets.find((item) => item.id === asset.id) ?? asset
      if (fresh.kind === 'cover' || fresh.kind === 'video' || fresh.durationMs) continue
      const ms = await probeDuration(mediaUrl(fresh.id))
      if (ms > 0) current = await updateDuration(current.id, fresh.id, ms)
    }
    return current
  }

  function keepDraft(next: Episode) {
    setEpisode(next)
    setTimeline(next.timeline ?? [])
    saved.current = signature(draft.current.title, draft.current.script, next.timeline ?? [], draft.current.preset)
  }

  function enqueueTake(blob: Blob, durationMs: number, filename: string) {
    takeQueue.current = [
      {
        id: crypto.randomUUID(),
        blob,
        durationMs,
        filename,
        label: 'Take (saving)',
      },
      ...takeQueue.current,
    ]
    syncPendingTakes()
    setError('')
    setRetry(null)
    void drainTakeQueue()
  }

  async function drainTakeQueue() {
    if (takeDrain.current || !episode) return
    takeDrain.current = true
    hold.current = true
    setTakeProcessing(true)
    try {
      // Save any manual script edits once before the queue starts writing transcripts.
      await flush()
      while (takeQueue.current.length > 0) {
        // Process oldest first so transcripts stay in recording order.
        const item = takeQueue.current[takeQueue.current.length - 1]
        syncPendingTakes()
        try {
          // Do not PATCH script between takes — the server already holds the accumulated text.
          const episodeId = episodeRef.current?.id
          if (!episodeId) throw new Error('Episode not loaded')
          let next = await uploadAsset(episodeId, item.blob, 'take', item.durationMs, item.filename)
          next = await withDurations(next)
          const take = [...next.assets].reverse().find((asset) => asset.kind === 'take')
          if (!take) throw new Error('The take was not saved')
          next = await transcribeAsset(episodeId, take.id)
          takeQueue.current = takeQueue.current.filter((entry) => entry.id !== item.id)
          adopt(next, true)
        } catch (err) {
          takeQueue.current = takeQueue.current.filter((entry) => entry.id !== item.id)
          setError(err instanceof Error ? err.message : 'Could not save the take')
          try {
            const episodeId = episodeRef.current?.id
            if (episodeId) {
              const fresh = await getEpisode(episodeId)
              adopt(fresh, true)
              const take = [...fresh.assets].reverse().find((asset) => asset.kind === 'take')
              if (take) setRetry({ label: 'Retry transcription', kind: 'transcribe', assetId: take.id })
            } else {
              syncPendingTakes()
            }
          } catch {
            syncPendingTakes()
          }
        }
      }
    } finally {
      hold.current = false
      takeDrain.current = false
      setTakeProcessing(false)
      syncPendingTakes()
    }
  }

  async function onPerformance(blob: Blob, durationMs: number, filename: string) {
    if (!episode) return
    hold.current = true
    setBusy(true)
    setError('')
      setStatus('Saving performance…')
    try {
      await flush()
      const next = await withDurations(await uploadAsset(episode.id, blob, 'performance', durationMs, filename))
      adopt(next, true)
      setStatus('')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Could not save the performance')
    } finally {
      hold.current = false
      setBusy(false)
    }
  }

  function addClip(asset: Asset) {
    setTimeline((clips) => [
      ...clips,
      {
        id: crypto.randomUUID(),
        assetId: asset.id,
        inMs: 0,
        outMs: asset.durationMs ?? 0,
        gain: 1,
      },
    ])
  }

  async function transcribe(asset: Asset) {
    if (!episode) return
    hold.current = true
    setBusy(true)
    setStatus('Transcribing…')
    setError('')
    setRetry(null)
    try {
      await flush()
      adopt(await transcribeAsset(episode.id, asset.id), true)
      setStatus('')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Transcription failed')
      setRetry({ label: 'Retry transcription', kind: 'transcribe', assetId: asset.id })
    } finally {
      hold.current = false
      setBusy(false)
    }
  }

  async function promote(asset: Asset) {
    if (!episode) return
    hold.current = true
    setBusy(true)
    setStatus('Promoting take…')
    setError('')
    try {
      await flush()
      adopt(await promoteTake(episode.id, asset.id), true)
      setStatus('')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Could not promote that take')
    } finally {
      hold.current = false
      setBusy(false)
    }
  }

  async function exportMaster() {
    if (!episode) return
    hold.current = true
    setBusy(true)
    setError('')
    setRetry(null)
    setStatus('Rendering master…')
    try {
      await flush()
      const buffer = await renderTimeline(draft.current.timeline, episode.assets, draft.current.preset)
      const wav = encodeWav(buffer)
      downloadBlob(wav, `vorapod-episode-${episode.id}.wav`)
      const next = await uploadMaster(episode.id, wav, Math.round(buffer.duration * 1000))
      adopt(await withDurations(next), true)
      setStatus('Master saved.')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Could not export the master')
      setRetry({ label: 'Retry export', kind: 'export' })
    } finally {
      hold.current = false
      setBusy(false)
    }
  }

  async function continueToPublish() {
    if (!episode) return
    hold.current = true
    setBusy(true)
    setError('')
    try {
      await flush()
      adopt(await markReady(episode.id), true)
      sessionStorage.setItem(stepKey(episodeId), 'post')
      setDraftStep('post')
      scrollToTop()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not continue to publish')
    } finally {
      hold.current = false
      setBusy(false)
    }
  }

  if (!episode) {
    return (
      <main className="shell">
        <header className="topbar">
          <div className="brand-lockup">
            <Link to="/" className="back-link" aria-label="Back to episodes">
              <span aria-hidden="true">←</span>
            </Link>
            <Link to="/" className="brand">
              VoraPod
            </Link>
          </div>
        </header>
        <p className="muted">{error || 'Loading episode…'}</p>
      </main>
    )
  }

  const master = episode.assets.find((asset) => asset.kind === 'master')
  const total = timelineDuration(timeline, episode.assets)
  const performanceCount = episode.assets.filter((asset) => asset.kind === 'performance').length
  const activeStep = episode.status === 'published' ? 'done' : episode.status === 'ready' ? 'publish' : draftStep
  const leaveBlocked = busy || recording || takesPending || Boolean(publishNav?.busy)
  const wide = activeStep === 'script' || activeStep === 'production' || activeStep === 'post'
  const shellClass = [
    'shell',
    wide ? 'shell-wide' : '',
    activeStep === 'script' || activeStep === 'production' ? 'shell-script' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <main ref={shellRef} className={shellClass}>
      <div ref={chromeRef} className={studioSticky ? 'studio-chrome studio-chrome-sticky' : 'studio-chrome'}>
        <header className="topbar">
          <div className="brand-lockup">
            {leaveBlocked ? (
              <span
                className="back-link is-disabled"
                aria-disabled="true"
                title="Wait for the current action to finish"
              >
                <span aria-hidden="true">←</span>
              </span>
            ) : (
              <Link to="/" className="back-link" aria-label="Back to episodes" title="Back to episodes">
                <span aria-hidden="true">←</span>
              </Link>
            )}
            <Link to="/" className="brand" aria-disabled={leaveBlocked || undefined} onClick={(event) => {
              if (leaveBlocked) event.preventDefault()
            }}>
              VoraPod
            </Link>
          </div>
          <span className={`badge ${episode.status}`}>{episode.status}</span>
        </header>

        {episode.status !== 'published' ? (
          <nav className="stepper" aria-label="Episode steps">
            <div className="stepper-steps">
              <span className={activeStep === 'script' ? 'step on' : 'step'}>1. Script</span>
              <span className={activeStep === 'production' ? 'step on' : 'step'}>2. Production</span>
              <span className={activeStep === 'post' ? 'step on' : 'step'}>3. Post-production</span>
              <span className={activeStep === 'publish' ? 'step on' : 'step'}>4. Publish</span>
            </div>
            <div className="stepper-actions">
              {activeStep === 'script' ? (
                <button
                  className="btn primary"
                  type="button"
                  disabled={recording || takesPending || !script.trim()}
                  onClick={() => goStep('production')}
                >
                  {takesPending ? 'Waiting for takes…' : 'Continue to production'}
                </button>
              ) : null}
              {activeStep === 'production' ? (
                <>
                  <button
                    className="btn ghost"
                    type="button"
                    disabled={busy || recording}
                    onClick={() => goStep('script')}
                  >
                    Back
                  </button>
                  <button
                    className="btn primary"
                    type="button"
                    disabled={busy || recording || performanceCount === 0}
                    onClick={() => goStep('post')}
                  >
                    Continue to post-production
                  </button>
                </>
              ) : null}
              {activeStep === 'post' ? (
                <>
                  <button className="btn ghost" type="button" disabled={busy} onClick={() => goStep('production')}>
                    Back
                  </button>
                  <button
                    className="btn primary"
                    type="button"
                    disabled={busy || !episode.hasMaster || episode.masterStale}
                    onClick={() => void continueToPublish()}
                  >
                    Continue to publish
                  </button>
                </>
              ) : null}
              {activeStep === 'publish' && publishNav ? (
                <>
                  <button className="btn ghost" type="button" disabled={publishNav.busy} onClick={publishNav.back}>
                    Back
                  </button>
                  <button
                    className="btn primary"
                    type="button"
                    disabled={!publishNav.canPublish}
                    onClick={publishNav.publish}
                  >
                    {publishNav.publishLabel}
                  </button>
                </>
              ) : null}
            </div>
          </nav>
        ) : null}
      </div>

      {status && draftStep !== 'script' ? <p className="status">{status}</p> : null}
      {error ? (
        <p className="error">
          {error}{' '}
          {retry ? (
            <button
              className="btn danger small"
              type="button"
              disabled={busy || takesPending}
              onClick={() => {
                if (retry.kind === 'export') {
                  void exportMaster()
                  return
                }
                const asset = episode.assets.find((item) => item.id === retry.assetId)
                if (asset) void transcribe(asset)
              }}
            >
              {retry.label}
            </button>
          ) : null}
        </p>
      ) : null}

      {episode.status === 'published' ? (
        <Published episode={episode} />
      ) : episode.status === 'ready' ? (
        <PublishPanel
          episode={episode}
          onNavChange={onPublishNavChange}
          onChange={(next) => {
            adopt(next, true)
            if (next.status === 'draft') goStep('post')
          }}
        />
      ) : draftStep === 'script' ? (
        <div className="step-panel">
          <div className="script-layout">
            <div className="script-pane-track">
              <section className="card stack script-pane script-pane-fill">
                <div className="section-head">
                  <div>
                    <h1>Script</h1>
                  </div>
                  <MicSelect deviceId={mic.deviceId} devices={mic.devices} onEnable={() => void mic.enable()} onChange={mic.choose} />
                </div>
                <label className="field">
                  <span>Episode title</span>
                  <input
                    type="text"
                    value={title}
                    disabled={takesPending}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder={defaultEpisodeTitle(episode.id)}
                  />
                </label>
                {mic.error ? <p className="error">{mic.error}</p> : null}
                <textarea
                  className={takesPending ? 'script script-readonly' : 'script'}
                  value={script}
                  readOnly={takesPending}
                  onChange={(event) => {
                    if (takesPending) return
                    setScript(event.target.value)
                  }}
                  placeholder="Your episode script will grow here."
                />
                <div className="record-row">
                  <RecorderButton
                    prominent
                    label="Record take"
                    liveLabel="Stop take"
                    deviceId={mic.deviceId}
                    disabled={recording}
                    pending={takesPending}
                    pendingLabel={
                      takeQueueCount > 1
                        ? `Saving & transcribing · ${takeQueueCount} in queue`
                        : takeProcessing
                          ? 'Saving & transcribing'
                          : undefined
                    }
                    onRecordingChange={setRecording}
                    onComplete={(blob, duration, filename) => enqueueTake(blob, duration, filename)}
                  />
                </div>
              </section>
            </div>

            <aside className="script-side">
              <Library
                episode={episode}
                kinds={['take']}
                busy={busy || takesPending}
                compact
                pendingItems={pendingTakes}
                onChange={keepDraft}
                onTranscribe={(asset) => void transcribe(asset)}
              />
            </aside>
          </div>
        </div>
      ) : draftStep === 'production' ? (
        <div className="step-panel">
          <div className="script-layout">
            <div className="script-pane-track">
              <section className="card stack script-pane script-pane-fill">
                <div className="section-head">
                  <div>
                    <p className="eyebrow">Step 2</p>
                    <h1>Production</h1>
                  </div>
                  <MicSelect deviceId={mic.deviceId} devices={mic.devices} onEnable={() => void mic.enable()} onChange={mic.choose} />
                </div>
                <p className="muted">
                  Read the script and record the speech A-roll. Capture as many takes as you need before mixing.
                </p>
                {mic.error ? <p className="error">{mic.error}</p> : null}
                <textarea className="script script-readonly" value={script} readOnly />
                <div className="record-row">
                  <RecorderButton
                    prominent
                    label="Record performance"
                    liveLabel="Stop recording"
                    deviceId={mic.deviceId}
                    disabled={busy || recording}
                    onRecordingChange={setRecording}
                    onComplete={(blob, duration, filename) => void onPerformance(blob, duration, filename)}
                  />
                </div>
              </section>
            </div>

            <aside className="script-side">
              <Library
                episode={episode}
                kinds={['performance', 'take']}
                busy={busy}
                compact
                onChange={keepDraft}
                onPromote={(asset) => void promote(asset)}
              />
            </aside>
          </div>
        </div>
      ) : (
        <div className="step-panel">
          <section className="card stack">
            <div>
              <p className="eyebrow">Step 3</p>
              <h1>Post-production</h1>
            </div>
            <p className="muted">
              Generate music and sound effects, then arrange production speech and beds on the timeline.
            </p>
          </section>

          <div className="edit-layout">
            <GeneratePanel
              episode={episode}
              deviceId={mic.deviceId}
              disabled={busy}
              onBusy={setBusy}
              onChange={(next) => {
                void withDurations(next).then((filled) => keepDraft(filled))
              }}
            />
            <div className="edit-side">
              <div className="card stack">
                <div className="section-head">
                  <h2>Episode library</h2>
                  <button className="btn ghost small" type="button" disabled={busy} onClick={() => setFavoritesOpen(true)}>
                    Favorites
                  </button>
                </div>
                <p className="muted">Speech takes stay on this episode. Pull shared music and SFX in from favorites.</p>
              </div>
              <Library
                episode={episode}
                kinds={['performance', 'music', 'sfx']}
                busy={busy}
                compact
                onChange={keepDraft}
                onFavoriteChange={(next) => {
                  void getEpisode(next.id).then((fresh) => keepDraft(fresh)).catch(() => keepDraft(next))
                }}
                onAdd={addClip}
              />
            </div>
          </div>

          <TimelineEditor
            clips={timeline}
            assets={episode.assets}
            preset={preset}
            disabled={busy}
            onChange={setTimeline}
            onPreset={setPreset}
          />

          <section className="card stack">
            <div className="section-head">
              <h2>Master</h2>
              <span className="muted">{formatClock(total)}</span>
            </div>
            <p className="muted">Export one mix from the timeline. Re-export replaces the previous master.</p>
            {master ? <audio controls preload="none" src={mediaUrl(master.id)} /> : null}
            {episode.masterStale ? <p className="warn">Export again. The timeline no longer matches the master.</p> : null}
            <button className="btn" type="button" disabled={busy || total <= 0} onClick={() => void exportMaster()}>
              Export master
            </button>
          </section>
          {favoritesOpen ? (
            <FavoritesModal
              episode={episode}
              busy={busy}
              onClose={() => setFavoritesOpen(false)}
              onChange={(next) => keepDraft(next)}
            />
          ) : null}
        </div>
      )}
    </main>
  )
}

function Published({ episode }: { episode: Episode }) {
  return (
    <div className="stack">
      <section className="card stack">
        <p className="eyebrow">Published</p>
        <h1>{episode.title || 'Untitled episode'}</h1>
        {episode.youtubeUrl ? (
          <a className="text-link" href={episode.youtubeUrl} target="_blank" rel="noreferrer">
            Open on YouTube
          </a>
        ) : null}
        {episode.hasCover ? <img className="cover" alt="" src={coverUrl(episode.id, episode.updatedAt)} /> : null}
        <textarea className="script" readOnly value={episode.scriptText} />
      </section>
      <Library episode={episode} readOnly showMaster />
    </div>
  )
}
