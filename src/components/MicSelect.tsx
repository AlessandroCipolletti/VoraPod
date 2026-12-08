import { useEffect, useState } from 'react'
import { cleanMicrophoneLabel, listMicrophones, podcastAudioConstraints } from '../lib/audio'

const STORAGE_KEY = 'vorapod.micId'
const LEGACY_STORAGE_KEY = 'fairpod.micId'

function readStoredMicId(): string {
  const current = localStorage.getItem(STORAGE_KEY)
  if (current) return current
  const legacy = localStorage.getItem(LEGACY_STORAGE_KEY)
  if (!legacy) return ''
  localStorage.setItem(STORAGE_KEY, legacy)
  localStorage.removeItem(LEGACY_STORAGE_KEY)
  return legacy
}

export function useMicrophone() {
  const [deviceId, setDeviceId] = useState(() => readStoredMicId())
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [error, setError] = useState('')

  async function refresh() {
    const found = await listMicrophones()
    setDevices(found)
    return found
  }

  useEffect(() => {
    void refresh()
      .then((found) => {
        setDeviceId((current) => {
          if (current && found.some((device) => device.deviceId === current)) return current
          const next = found[0]?.deviceId ?? ''
          if (next) localStorage.setItem(STORAGE_KEY, next)
          return next
        })
      })
      .catch(() => setDevices([]))
  }, [])

  async function enable() {
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: podcastAudioConstraints() })
      stream.getTracks().forEach((track) => track.stop())
      const found = await refresh()
      if (!deviceId && found[0]?.deviceId) {
        choose(found[0].deviceId)
      }
    } catch {
      setError('Allow microphone access to record.')
    }
  }

  function choose(next: string) {
    setDeviceId(next)
    localStorage.setItem(STORAGE_KEY, next)
  }

  return { deviceId, devices, error, enable, choose }
}

export function MicSelect({
  deviceId,
  devices,
  onEnable,
  onChange,
}: {
  deviceId: string
  devices: MediaDeviceInfo[]
  onEnable: () => void
  onChange: (id: string) => void
}) {
  const labeled = devices.some((device) => device.label)
  return (
    <div className="mic">
      {devices.length === 0 || !labeled ? (
        <button className="btn ghost small" type="button" onClick={onEnable}>
          Choose microphone
        </button>
      ) : (
        <label>
          <select
            aria-label="Microphone"
            value={deviceId}
            onChange={(event) => onChange(event.target.value)}
          >
            {devices.map((device, index) => (
              <option key={device.deviceId || index} value={device.deviceId}>
                {device.label ? cleanMicrophoneLabel(device.label, index) : `Microphone ${index + 1}`}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}
