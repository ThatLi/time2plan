import { useState } from 'react'
import { 
    getWeekDays, 
    shiftDate,
    getTodayDateKey,
} from "./calendarDates.js"
import {
    getSlotAtPosition,
    getSelectionInterval,
} from "./calendarSelection.js"

const hours = Array.from({ length: 24 }, (_, hour) => hour)

function getPointerSlot(event) {
    const column = event.currentTarget
    const bounds = column.getBoundingClientRect()

    return getSlotAtPosition(
        event.clientY - bounds.top, // get vertical position
        column.clientHeight,
    )
}

/**
 * Render the selected weekly calendar and handle date navigation.
 * 
 * @param heading    the name of the heading shown at the top
 * @param activities the sample activity being displayed
 * @param onCreateActivity the function to add new activities
 * @param onRenameActivity the function to rename activities
 */
function WeeklyCalendar({ 
        heading, 
        activities, 
        onCreateActivity,
        onRenameActivity,
    }) {
    const [selectedDate, setSelectedDate] = useState(getTodayDateKey) // lazy initializer
    const days = getWeekDays(selectedDate)

    const [draft, setDraft] = useState(null)
    const draftInterval = draft
        ? getSelectionInterval(draft.anchorSlot, draft.focusSlot)
        : null

    const [activityName, setActivityName] = useState('')

    const [editedName, setEditedName] = useState('')

    const [selectedActivityId, setSelectedActivityId] = useState(null)
    const selectedActivity =
        activities.find((activity) => activity.id === selectedActivityId) ?? null

    function startSelection(event, date) {
        if (event.button !== 0 || !event.isPrimary) return

        setActivityName('')
        const slot = getPointerSlot(event)

        event.currentTarget.setPointerCapture(event.pointerId)

        setDraft({
            date,
            anchorSlot: slot,
            focusSlot: slot,
        })
    }

    function updateSelection(event) {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return

        const slot = getPointerSlot(event)

        setDraft((current) =>
            current ? {...current, focusSlot: slot } : current
        )
    }

    function finishSelection(event) {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return

        updateSelection(event)
        event.currentTarget.releasePointerCapture(event.pointerId)
    }

    function cancelSelection() {
        setDraft(null)
        setActivityName('')
    }

    function submitActivity(event) {
        event.preventDefault()

        const name = activityName.trim()
        if (!draft || !name) return

        onCreateActivity({
            name,
            date: draft.date,
            startMinutes: draftInterval.startMinutes,
            endMinutes: draftInterval.endMinutes,
        })

        cancelSelection()
    }

    function submitRename(event) {
        event.preventDefault()

        const name = editedName.trim()
        if (!selectedActivity || !name) return

        onRenameActivity(selectedActivity.id, name)
        setEditedName(name)
    }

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
                            <div 
                                className="day-column" 
                                key={day.date}
                                onPointerDown={(event) => startSelection(event, day.date)}
                                onPointerMove={updateSelection}
                                onPointerUp={finishSelection}
                                onPointerCancel={() => setDraft(null)}
                            >
                                {
                                    activities
                                        .filter((activity) => activity.date === day.date)
                                        .map((activity, index, dayActivities) =>
                                        <div 
                                            className={
                                                selectedActivityId === activity.id
                                                    ? 'activity activity-selected'
                                                    : 'activity'
                                            }
                                            key={activity.id}
                                            title={activity.name}
                                            style={{
                                                top: activity.startMinutes,
                                                height: activity.endMinutes - activity.startMinutes,
                                                left: `calc(${(index / dayActivities.length) * 100}% + 2px)`,
                                                width: `calc(${100 / dayActivities.length}% - 4px)`,
                                            }}
                                        >
                                            <button
                                                type="button"
                                                className="activity-name"
                                                aria-pressed={selectedActivityId === activity.id}
                                                onPointerDown={(event) => event.stopPropagation()}
                                                onClick={() => {
                                                    cancelSelection()
                                                    setSelectedActivityId(activity.id)
                                                    setEditedName(activity.name)
                                                }}
                                            >
                                                {activity.name}
                                            </button>
                                        </div>)
                                }

                                {draft?.date === day.date && (
                                    <div
                                        className="selection-preview"
                                        style={{
                                            top: draftInterval.startMinutes,
                                            height: 
                                                draftInterval.endMinutes - draftInterval.startMinutes,
                                        }}
                                    />
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {selectedActivity && (
                <form className="activity-form" onSubmit={submitRename}>
                    <p>
                        Selected: <strong>{selectedActivity.name}</strong>
                        {' — '}
                        <time dateTime={selectedActivity.date}>
                            {selectedActivity.date}
                        </time>
                    </p>

                    <label>
                        Edit name:{' '}
                        <input 
                            type="text"
                            value={editedName}
                            onChange={(event) => setEditedName(event.target.value)}
                            required
                        />
                    </label>

                    <button type="submit" disabled={!editedName.trim()}>
                        Save name
                    </button>

                    <button
                        type="button"
                        onClick={() => setEditedName(selectedActivity.name)}
                    >
                        Discard edits
                    </button>

                    <button
                        type="button"
                        onClick={() => setSelectedActivityId(null)}
                    >
                        Clear selection
                    </button>
                </form>
            )}

            {draft && (
                <form className="activity-form" onSubmit={submitActivity}>
                    <p>
                        New activity on <time dateTime={draft.date}>{draft.date}</time>
                    </p>

                    <label>
                        Activity name:{' '}
                        <input 
                            type="text"
                            value={activityName}
                            onChange={(event) => setActivityName(event.target.value)}
                            required
                        />
                    </label>

                    <button type="submit" disabled={!activityName.trim()}>
                        Add activity
                    </button>

                    <button type="button" onClick={cancelSelection}>
                        Cancel
                    </button>

                    <p>Activities are kept only until this page is reloaded</p>
                </form>
            )}
        </section>
    )
}

export default WeeklyCalendar