import WeeklyCalendar from './WeeklyCalendar'
import { 
  subtractInterval, 
  resizeInterval
} from './calendarIntervals.js'
import { useState } from 'react'
import './App.css'

const sampleActivities = [
    {
        id: 'sample-study',
        name: 'Study',
        date: '2026-12-14',
        startMinutes: 540,
        endMinutes: 630,
    },
]

function App() {
  const [activities, setActivities] = useState(sampleActivities)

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

  return (
    <main className="app">
      <header>
        <h1>Time2Plan</h1>
        <p>Like when2meet, but for your own timetable.</p>
      </header>

      <WeeklyCalendar 
        heading="Calendar" 
        activities={activities}
        onCreateActivities={addActivities}
        onRenameActivity={renameActivity}
        onEraseActivityTime={eraseActivityTime}
        onResizeActivity={resizeActivity}
      />

      <section aria-labelledby="test-heading">
        <h2 id="test-heading">Testing section</h2>
        <p>Your Monday–Sunday timetable will appear here.</p>
      </section>
    </main>
  )
}

export default App
