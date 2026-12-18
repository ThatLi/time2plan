import WeeklyCalendar from './WeeklyCalendar'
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
  return (
    <main className="app">
      <header>
        <h1>Time2Plan</h1>
        <p>Like when2meet, but for your own timetable.</p>
      </header>

      <WeeklyCalendar 
        heading="Calendar" 
        activities={sampleActivities}
      />

      <section aria-labelledby="test-heading">
        <h2 id="test-heading">Testing section</h2>
        <p>Your Monday–Sunday timetable will appear here.</p>
      </section>
    </main>
  )
}

export default App
