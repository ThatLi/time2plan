const days = [
    { label: 'Monday', date: '2026-12-14' },
    { label: 'Tuesday', date: '2026-12-15' },
    { label: 'Wednesday', date: '2026-12-16' },
    { label: 'Thursday', date: '2026-12-17' },
    { label: 'Friday', date: '2026-12-18' },
    { label: 'Saturday', date: '2026-12-19' },
    { label: 'Sunday', date: '2026-12-20' },
]

const hours = Array.from({ length: 24 }, (_, hour) => hour)

const sampleActivities = [
    {
        id: 'sample-study',
        name: 'Study',
        date: '2026-12-14',
        startMinutes: 540,
        endMinutes: 630,
    },
]

function WeeklyCalendar({ heading }) {
    return (
        <section aria-labelledby="calendar-heading">
            <h2 id="calendar-heading">{heading}</h2>
            <div className="calendar-scroll">
                <div className="calendar-grid">
                    <div className="weekday-headings">
                        <span>Time</span>

                        {days.map((day) => (
                            <h3 key={day.date}>
                                {day.label}
                                <br />
                                <time dateTime={day.date}>{day.date}</time>
                            </h3>
                        ))}
                    </div>

                    <div className="calendar-body">
                        <div className="time-labels">
                            {hours.map((hour) => (
                                <div className="time-label" key={hour}>
                                    {String(hour).padStart(2, '0')}:00
                                </div>
                            ))}
                            <div className="end-time">24:00</div>
                        </div>

                        {days.map((day) => (
                            <div className="day-column" key={day.date}>
                                {
                                    sampleActivities
                                        .filter((activity) => activity.date === day.date)
                                        .map((activity) =>
                                        <div 
                                            className="activity"
                                            key={activity.id}
                                            style={{
                                                top: activity.startMinutes,
                                                height: activity.endMinutes - activity.startMinutes,
                                            }}
                                        >
                                            {activity.name}
                                        </div>)
                                }
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </section>
    )
}

export default WeeklyCalendar