import { useState } from 'react'
import { 
    getWeekDays, 
    shiftDate,
    getTodayDateKey,
} from "./calendarDates.js"

const hours = Array.from({ length: 24 }, (_, hour) => hour)

/**
 * Render the selected weekly calendar and handle date navigation.
 * 
 * @param heading    the name of the heading shown at the top
 * @param activities the sample activity being displayed
 */
function WeeklyCalendar({ heading, activities }) {
    const [selectedDate, setSelectedDate] = useState(getTodayDateKey) // lazy initializer
    const days = getWeekDays(selectedDate)

    return (
        <section aria-labelledby="calendar-heading">
            <h2 id="calendar-heading">{heading}</h2>
            <div className="calendar-navigation">
                <button
                    type="button"
                    onClick={() => {
                        setSelectedDate((current) => shiftDate(current, -7))
                    }}
                >
                    Previous Week
                </button>

                <button
                    type="button"
                    onClick={() => setSelectedDate(getTodayDateKey())}
                >
                    Today
                </button>

                <button
                    type="button"
                    onClick={() => {
                        setSelectedDate((current) => shiftDate(current, 7))
                    }}
                >
                    Next Week
                </button>

                <label>
                    Go to date:{' '}
                    <input
                        type="date"
                        value={selectedDate}
                        onChange={(event) => {
                            const input = event.target

                            if (input.value && input.validity.valid) {
                                setSelectedDate(input.value)
                            }
                        }}
                    />
                </label>
            </div>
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
                                    activities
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