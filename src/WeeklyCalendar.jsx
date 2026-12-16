const weekdays = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
]
const hours = Array.from({ length: 24 }, (_, hour) => hour)

function WeeklyCalendar({ heading }) {
    return (
        <section aria-labelledby="calendar-heading">
            <h2 id="calendar-heading">{heading}</h2>
            <div className="calendar-scroll">
                <div className="calendar-grid">
                    <div className="weekday-headings">
                        <span>Time</span>

                        {weekdays.map((day) => (
                            <h3 key={day}>{day}</h3>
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

                        {weekdays.map((day) => (
                            <div className="day-column" key={day} />
                        ))}
                    </div>
                </div>
            </div>
        </section>
    )
}

export default WeeklyCalendar