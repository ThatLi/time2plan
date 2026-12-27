import BackupImport from './BackupImport.jsx'
import ShareCalendar from './ShareCalendar.jsx'
import { createSharingClient, parseSharedId } from './calendarSharing.js'
import { downloadBackup } from './calendarBackup.js'
import { 
  subtractInterval, 
  resizeInterval
} from './calendarIntervals.js'
import { 
  loadActivities,
  queueActivitiesSave,
  sharedDatabaseName,
  loadSharedCalendar,
  initializeSharedCalendar,
} from './calendarStorage.js'
import OfflineStatus from './OfflineStatus.jsx'
import WeeklyCalendar from './WeeklyCalendar'
import './App.css'

import { useEffect, useState } from 'react'

const sharingClient = createSharingClient(import.meta.env.VITE_SHARING_API_URL ?? '')

function CalendarApp({ sharedId }) {
  const databaseName = sharedId ? sharedDatabaseName(sharedId) : 'time2plan'
  const [activities, setActivities] = useState([])

  const [loadState, setLoadState] = useState({
    status: 'loading',
    error: '',
  })

  const [savedActivities, setSavedActivities] = useState(null)
  const [saveError, setSaveError] = useState(null)
  const [saveAttempt, setSaveAttempt] = useState(0)

  const [isImporting, setIsImporting] = useState(false)
  const [calendarRevision, setCalendarRevision] = useState(0)
  const [calendarControls, setCalendarControls] = useState(null)

  useEffect(() => {
    let active = true

    async function loadCalendar() {
      if (!sharedId) return loadActivities()
      const local = await loadSharedCalendar(sharedId)
      if (local !== null) return local
      const snapshot = await sharingClient.fetchSnapshot(sharedId)
      return initializeSharedCalendar(sharedId, snapshot)
    }

    loadCalendar()
      .then((storedActivities) => {
        if (!active) return

        setActivities(storedActivities)
        setSavedActivities(storedActivities)
        setLoadState({
          status: 'ready',
          error: '',
        })
      })
      .catch((error) => {
        if (!active) return

        setLoadState({
          status: 'error',
          error: String(error),
        })
      })

    return () => {
      active = false
    }
  }, [sharedId])

  useEffect(() => {
    if (
      loadState.status !== 'ready' ||
      isImporting ||
      activities === savedActivities
    ) {
      return
    }

    let active = true

    queueActivitiesSave(activities, databaseName)
      .then(() => {
        if (!active) return

        setSavedActivities(activities)
        setSaveError(null)
      })
      .catch((error) => {
        if (!active) return

        setSaveError({
          snapshot: activities,
          message: String(error),
        })
      })

    return () => {
      active = false
    }
  }, [
    activities, 
    savedActivities, 
    loadState.status, 
    saveAttempt,
    isImporting,
    databaseName,
  ])

  function addActivities(detailsList) {
    const newActivities = detailsList.map((details) => ({
      ...details,
      id: crypto.randomUUID(),
    }))

    setActivities((current) => [...current, ...newActivities])
  }

  function renameActivity(activityId, newName) {
    const name = newName.trim()
    if (!name) return

    setActivities((current) =>
      current.map((activity) =>
        activity.id === activityId
          ? { ...activity, name }
          : activity
      )
    )
  }

  function eraseActivityTime(activityId, date, erased) {
    const splitId = crypto.randomUUID()

    setActivities((current) => 
      current.flatMap((activity) => {
        if (activity.id !== activityId || activity.date !== date) {
          return [activity]
        }

        return subtractInterval(activity, erased).map((interval, index) => ({
          ...activity,
          ...interval,
          id: index === 0 ? activity.id : splitId,
        }))
      })
    )
  }

  function resizeActivity(activityId, boundary, minutes) {
    setActivities((current) =>
      current.map((activity) =>
        activity.id === activityId
          ? resizeInterval(activity, boundary, minutes)
          : activity
      )
    )
  }

  async function replaceCalendar(importedActivities) {
    setIsImporting(true)

    try {
      await queueActivitiesSave(importedActivities, databaseName)

      setActivities(importedActivities)
      setSavedActivities(importedActivities)
      setSaveError(null)
      setCalendarRevision((current) => current + 1)
    } finally {
      setIsImporting(false)
    }
  }

  const isSaved = activities === savedActivities
  const currentSaveError =
    saveError?.snapshot === activities
      ? saveError.message
      : ''

  return (
    <main className="app">
      <div className="planner-layout">
        <aside className="planner-sidebar" aria-label="Calendar controls">
          <header>
            <h1>Time2Plan</h1>
            <p>Like when2meet, but timetable.</p>
          </header>
          {sharedId && <p>Editing your local copy of a shared calendar. Changes stay in this browser.
            {' '}<a href={import.meta.env.BASE_URL}>Open personal calendar</a>
          </p>}
          <div ref={setCalendarControls} inert={isImporting} />
          <OfflineStatus />

          {loadState.status === 'loading' && (
            <p role="status">Loading calendar…</p>
          )}

          {loadState.status === 'error' && (
            <p role="alert">
              Could not load the calendar: {loadState.error}
              {' '}Reload the page to try again.
            </p>
          )}

          {loadState.status === 'ready' && (
            <>
              <p role="status">
                {isImporting
                  ? 'Replacing calendar… Keep this page open.'
                  : isSaved
                    ? 'Saved in this browser.'
                    : currentSaveError
                      ? 'Changes are not saved.'
                      : 'Saving… Keep this page open.'}
              </p>

              {!isSaved && currentSaveError && (
                <div role="alert">
                  <p>{currentSaveError}</p>

                  <button
                    type="button"
                    onClick={() => {
                      setSaveError(null)
                      setSaveAttempt((current) => current + 1)
                    }}
                    disabled={isImporting}
                  >
                    Retry saving
                  </button>
                </div>
              )}

              <div className="calendar-actions">
                <button
                  type="button"
                  onClick={() => downloadBackup(activities)}
                >
                  Export backup
                </button>
                <ShareCalendar activities={activities} databaseName={databaseName}
                  client={sharingClient} disabled={isImporting} />
              </div>

              <BackupImport
                onReplaceCalendar={replaceCalendar}
                isImporting={isImporting}
              />
            </>
          )}
        </aside>

        {loadState.status === 'ready' && (
          <div className="planner-calendar" inert={isImporting}>
            <WeeklyCalendar
              key={calendarRevision}
              controlsContainer={calendarControls}
              activities={activities}
              onCreateActivities={addActivities}
              onRenameActivity={renameActivity}
              onEraseActivityTime={eraseActivityTime}
              onResizeActivity={resizeActivity}
            />
          </div>
        )}
      </div>
    </main>
  )
}

function App() {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const update = () => setHash(window.location.hash)
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  let sharedId
  try {
    sharedId = parseSharedId(hash)
  } catch (error) {
    return <main className="app"><h1>Time2Plan</h1><p role="alert">{error.message}</p>
      <a href={import.meta.env.BASE_URL}>Open personal calendar</a></main>
  }
  return <CalendarApp key={sharedId ?? 'personal'} sharedId={sharedId} />
}

export default App
