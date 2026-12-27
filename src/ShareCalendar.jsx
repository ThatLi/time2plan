import { useEffect, useRef, useState } from 'react'
import { snapshotKey, sharingURL } from './calendarSharing.js'

function readHistory(storageKey) {
  try {
    const history = JSON.parse(localStorage.getItem(storageKey))
    if (typeof history?.published?.key === 'string' && typeof history?.published?.id === 'string') {
      sharingURL(history.published.id, window.location.href)
      return { published: history.published, copiedKey: typeof history.copiedKey === 'string' ? history.copiedKey : null }
    }
  } catch { /* Missing or unusable history does not affect the saved calendar. */ }
  return { published: null, copiedKey: null }
}

function ShareCalendar({ activities, databaseName, client, disabled }) {
  const storageKey = `time2plan-sharing:${databaseName}`
  const [history, setHistory] = useState(() => readHistory(storageKey))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [historyWarning, setHistoryWarning] = useState('')
  const [fallbackLink, setFallbackLink] = useState('')
  const mounted = useRef(false)
  const inFlight = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const currentKey = snapshotKey(activities)
  const outdated = history.copiedKey !== null && history.copiedKey !== currentKey

  function remember(next) {
    setHistory(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setHistoryWarning('')
    } catch {
      setHistoryWarning('Link history could not be saved. Keep a copy of your link.')
    }
  }

  async function copyLink() {
    if (inFlight.current || disabled) return
    inFlight.current = true
    setBusy(true)
    setError('')
    setMessage('')
    setFallbackLink('')
    // Capture this exact version; edits during upload must leave its link stale.
    const key = currentKey
    let published = history.published
    try {
      if (published?.key !== key) {
        const id = await client.createSnapshot(activities)
        if (!mounted.current) return
        published = { key, id }
        remember({ ...history, published })
      }
      const url = sharingURL(published.id, window.location.href)
      setFallbackLink(url)
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard is unavailable')
        await navigator.clipboard.writeText(url)
        if (!mounted.current) return
        remember({ published, copiedKey: key })
        setMessage('Sharing link copied. Anyone with the link can open their own editable copy.')
      } catch {
        if (mounted.current) setError('Could not copy automatically. Select and copy the sharing link below, or press the button again.')
      }
    } catch (failure) {
      if (mounted.current) setError(`Could not create sharing link: ${failure.message}`)
    } finally {
      inFlight.current = false
      if (mounted.current) setBusy(false)
    }
  }

  return (
    <div className="share-calendar">
      <button type="button" disabled={disabled || busy} onClick={copyLink}>
        {busy ? 'Preparing sharing link…' : outdated ? 'Copy new sharing link' : 'Copy sharing link'}
      </button>
      {message && <p role="status">{message}</p>}
      {historyWarning && <p role="status">{historyWarning}</p>}
      {outdated && <p role="status">The previously copied link contains an older version of this calendar.</p>}
      {error && <p role="alert">{error}</p>}
      {fallbackLink && <label>Sharing link:{' '}
        <input type="url" readOnly value={fallbackLink} onFocus={(event) => event.target.select()}
          onCopy={() => {
            remember({ published: history.published, copiedKey: history.published.key })
            setMessage('Sharing link copied.')
          }} />
      </label>}
    </div>
  )
}

export default ShareCalendar
