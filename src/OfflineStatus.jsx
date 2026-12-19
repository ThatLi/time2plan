import { useEffect, useState } from 'react'
import { watchOfflineSupport } from './offlineSupport.js'

function OfflineStatus() {
  const [offline, setOffline] = useState({
    phase: 'preparing',
    error: '',
    updateAvailable: false,
    updateError: '',
  })
  const [attempt, setAttempt] = useState(0)
  const [checkingUpdates, setCheckingUpdates] = useState(false)
  const [updateMessage, setUpdateMessage] = useState('')
  const supported = 'serviceWorker' in navigator && window.isSecureContext

  useEffect(() => {
    if (!import.meta.env.PROD || !supported) return

    const workerURL = new URL(`${import.meta.env.BASE_URL}sw.js`, location.href).href
    return watchOfflineSupport({
      serviceWorkers: navigator.serviceWorker,
      events: window,
      workerURL,
      repair: attempt > 0,
      onChange: (patch) => setOffline((current) => ({ ...current, ...patch })),
    })
  }, [attempt, supported])

  async function checkForUpdates() {
    setCheckingUpdates(true)
    setUpdateMessage('')
    try {
      const registration = await navigator.serviceWorker.getRegistration()
      if (!registration) throw new Error('Offline setup has not finished yet.')
      await registration.update()
      setUpdateMessage('Update check complete.')
    } catch (error) {
      setUpdateMessage(`Could not check for updates: ${error.message || error}`)
    } finally {
      setCheckingUpdates(false)
    }
  }

  if (!import.meta.env.PROD) return null
  if (!supported) {
    return <p role="status">Offline reopening requires a supported browser and HTTPS or localhost.</p>
  }

  const messages = {
    preparing: 'Preparing offline access… Keep this page open.',
    ready: 'Ready to reopen offline.',
    unconfirmed: 'Offline readiness could not be confirmed.',
  }

  return (
    <section className="offline-status" aria-label="Offline access">
      <p role="status">{messages[offline.phase]}</p>
      {offline.error && <p role="alert">{offline.error}</p>}
      {offline.phase === 'unconfirmed' && (
        <button type="button" onClick={() => {
          setOffline((current) => ({ ...current, phase: 'preparing', error: '', updateError: '' }))
          setAttempt((current) => current + 1)
        }}>
          Retry offline setup
        </button>
      )}
      {offline.updateAvailable && (
        <p role="status">
          An app update is ready. Once your changes are saved, close all Time2Plan
          tabs and reopen the app. If an older view remains, reload normally after reopening.
        </p>
      )}
      {offline.updateError && <p role="alert">{offline.updateError}</p>}
      <button type="button" disabled={checkingUpdates} onClick={checkForUpdates}>
        {checkingUpdates ? 'Checking for updates…' : 'Check for app updates'}
      </button>
      {updateMessage && <p role="status">{updateMessage}</p>}
    </section>
  )
}

export default OfflineStatus
