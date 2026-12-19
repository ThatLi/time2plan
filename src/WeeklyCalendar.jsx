import { useState } from 'react'
import { 
    getWeekDays, 
    shiftDate,
    getTodayDateKey,
} from "./calendarDates.js"
import { resizeInterval } from './calendarIntervals.js'
import {
    getSlotAtPosition,
    getSelectionInterval,
    getDatedSelection,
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

// Returns unsnapped minutes from the top of the column
function getPointerMinutes(event, column = event.currentTarget) {
    const bounds = column.getBoundingClientRect()

    return ((event.clientY - bounds.top) / column.clientHeight * 1440)
}

function getAddFocus(event, draft) {
    const element = document.elementFromPoint(
        event.clientX,
        event.clientY,
    )
    const column = element?.closest('.day-column')

    if (
        !column ||
        column.parentElement !== event.currentTarget.parentElement
    ) {
        return null
    }

    const date = column.dataset.date
    const allowedDates = [
        shiftDate(draft.date, -1),
        draft.date,
        shiftDate(draft.date, 1),
    ]

    if (!allowedDates.includes(date)) return null

    const bounds = column.getBoundingClientRect()

    return {
        date,
        slot: getSlotAtPosition(
        event.clientY - bounds.top,
        column.clientHeight,
        ),
    }
}

/**
 * Render the selected weekly calendar.
 * 
 * @param heading    the name of the heading shown at the top
 * @param activities the sample activity being displayed
 * @param onCreateActivities the function to add new activities
 * @param onRenameActivity the function to rename activities
 * @param onEraseActivityTime the function to erase activities' intervals
 * @param onResizeActivity the function to resize activities' intervals
 */
function WeeklyCalendar({ 
    heading, 
    activities, 
    onCreateActivities,
    onRenameActivity,
    onEraseActivityTime,
    onResizeActivity,
}) {
    const [selectedDate, setSelectedDate] = useState(getTodayDateKey) // lazy initializer
    const days = getWeekDays(selectedDate)

    const [showBoundaryDays, setShowBoundaryDays] = useState(false)
    const visibleDays = showBoundaryDays
        ? [
            {
                label: 'Sunday',
                date: shiftDate(days[0].date, -1),
                context: 'Previous week',
            },
            ...days,
            {
                label: 'Monday',
                date: shiftDate(days[6].date, 1),
                context: 'Next week',
            },
            ]
        : days

    const [draft, setDraft] = useState(null)
    const draftIntervals = !draft
        ? []
        : draft.mode === 'add'
            ? getDatedSelection(
                { date: draft.date, slot: draft.anchorSlot },
                { date: draft.focusDate, slot: draft.focusSlot },
            )
            : [{
                date: draft.date,
                ...getSelectionInterval(draft.anchorSlot, draft.focusSlot),
            }]

    const [activityName, setActivityName] = useState('')

    const [editedName, setEditedName] = useState('')

    const [selectedActivityId, setSelectedActivityId] = useState(null)
    const selectedActivity =
        activities.find((activity) => activity.id === selectedActivityId) ?? null

    const [mode, setMode] = useState('add')

    const [resizeDraft, setResizeDraft] = useState(null)

    function changeMode(nextMode) {
        cancelSelection()
        setMode(nextMode)
    }

    function startSelection(event, date) {
        if (event.button !== 0 || !event.isPrimary) return

        if (
            mode === 'erase' &&
            (!selectedActivity || selectedActivity.date !== date)
        ) {
            return
        }

        setActivityName('')
        const slot = getPointerSlot(event)

        event.currentTarget.setPointerCapture(event.pointerId)

        setDraft({
            date,
            anchorSlot: slot,
            focusDate: date,
            focusSlot: slot,
            mode,
            activityId: mode === 'erase' ? selectedActivity.id : null,
        })
    }

    function updateSelection(event) {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return

        if (resizeDraft) {
            const minutes =
                getPointerMinutes(event) - resizeDraft.pointerOffset

            setResizeDraft((current) =>
                current ? { ...current, minutes } : current
            )
            return
        }

        if (draft?.mode === 'add') {
            const focus = getAddFocus(event, draft)

            if (focus) {
                setDraft((current) =>
                current
                    ? {
                        ...current,
                        focusDate: focus.date,
                        focusSlot: focus.slot,
                    }
                    : current
                )
            }

            return
        }

        const slot = getPointerSlot(event)

        setDraft((current) =>
            current ? {...current, focusSlot: slot } : current
        )
    }

    function finishSelection(event) {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return

        if (resizeDraft) {
            const minutes =
                getPointerMinutes(event) - resizeDraft.pointerOffset

            event.currentTarget.releasePointerCapture(event.pointerId)

            onResizeActivity(
                resizeDraft.activity.id,
                resizeDraft.boundary,
                minutes
            )

            setResizeDraft(null)
            return
        }

        if (draft?.mode === 'add') {
            const focus = getAddFocus(event, draft)

            event.currentTarget.releasePointerCapture(event.pointerId)

            if (focus) {
                setDraft({
                ...draft,
                focusDate: focus.date,
                focusSlot: focus.slot,
                })
            }

            return
        }

        const focusSlot = getPointerSlot(event)
        event.currentTarget.releasePointerCapture(event.pointerId)

        if (!draft) return

        if (draft.mode === 'erase') {
            const erased = getSelectionInterval(draft.anchorSlot, focusSlot)

            onEraseActivityTime(draft.activityId, draft.date, erased)
            cancelSelection()
            setSelectedActivityId(null)
        } else {
            setDraft({ ...draft, focusSlot })
        }
    }

    function cancelSelection() {
        setDraft(null)
        setActivityName('')
    }

    function submitActivity(event) {
        event.preventDefault()

        const name = activityName.trim()
        if (!draft || draft.mode !== 'add' || !name) return

        onCreateActivities(
            draftIntervals.map((interval) => ({
                ...interval,
                name,
            }))
        )

        cancelSelection()
    }

    function submitRename(event) {
        event.preventDefault()

        const name = editedName.trim()
        if (!selectedActivity || !name) return

        onRenameActivity(selectedActivity.id, name)
        setEditedName(name)
    }

    function getDisplayedInterval(activity) {
        if (resizeDraft?.activity.id !== activity.id) {
            return activity
        }

        return resizeInterval(
            resizeDraft.activity,
            resizeDraft.boundary,
            resizeDraft.minutes,
        )
    }

    function startResize(event, activity, boundary) {
        event.stopPropagation()
        if (event.button !== 0 || !event.isPrimary) return

        const column = event.currentTarget.closest('.day-column')
        const minutes = 
            boundary === 'start'
                ? activity.startMinutes
                : activity.endMinutes

        cancelSelection()
        column.setPointerCapture(event.pointerId)

        setResizeDraft({
            activity,
            boundary,
            minutes,
            pointerOffset: getPointerMinutes(event, column) - minutes,
        })
    }

    return (
        <section aria-labelledby="calendar-heading">
            <h2 id="calendar-heading">{heading}</h2>

            <div role="group" aria-label="Calendar mode">
                <button
                    type="button"
                    aria-pressed={mode === 'add'}
                    onClick={() => changeMode('add')}
                >
                    Add
                </button>

                <button
                    type="button"
                    aria-pressed={mode === 'erase'}
                    onClick={() => changeMode('erase')}
                >
                    Erase
                </button>
            </div>

            <p>
                {mode === 'add'
                    ? 'Add mode: drag to select time for a new activity.'
                    : 'Erase mode: click an activity name, then drag on its date to erase time.'}
            </p>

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

            <label>
                <input
                    type="checkbox"
                    checked={showBoundaryDays}
                    disabled={draft !== null || resizeDraft !== null}
                    onChange={(event) =>
                        setShowBoundaryDays(event.target.checked)
                    }
                />
                {' '}Show boundary days
            </label>

            <div className="calendar-scroll">
                <div 
                    className="calendar-grid"
                    style={{
                        '--day-count': visibleDays.length,
                        '--calendar-min-width': `${64 + visibleDays.length * 100}px`,
                    }}
                >
                    <div className="weekday-headings">
                        <span>Time</span>

                        {visibleDays.map((day) => (
                            <h3 
                                key={day.date}
                                className={day.context ? 'boundary-day' : undefined}
                            >
                                {day.label}
                                <br />
                                <time dateTime={day.date}>{day.date}</time>

                                {day.context && (
                                    <small className="boundary-label">{day.context}</small>
                                )}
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

                        {visibleDays.map((day) => (
                            <div 
                                className={
                                    day.context
                                        ? 'day-column boundary-day'
                                        : 'day-column'
                                }
                                key={day.date}
                                onPointerDown={(event) => startSelection(event, day.date)}
                                onPointerMove={updateSelection}
                                onPointerUp={finishSelection}
                                onPointerCancel={() => {
                                    setDraft(null)
                                    setResizeDraft(null)
                                }}
                                data-date={day.date}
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
                                                top: getDisplayedInterval(activity).startMinutes,
                                                height: 
                                                    getDisplayedInterval(activity).endMinutes -
                                                    getDisplayedInterval(activity).startMinutes,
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

                                            {selectedActivityId === activity.id && (
                                                <>
                                                    <div 
                                                        className="resize-handle resize-start"
                                                        role="separator"
                                                        aria-orientation="horizontal"
                                                        aria-label={`Start of ${activity.name}`}
                                                        title="Drag to change start time"
                                                        onPointerDown={(event) => 
                                                            startResize(event, activity, 'start')
                                                        }
                                                    />

                                                    <div
                                                        className="resize-handle resize-end"
                                                        role="separator"
                                                        aria-orientation="horizontal"
                                                        aria-label={`End of ${activity.name}`}
                                                        title="Drag to change end time"
                                                        onPointerDown={(event) => 
                                                            startResize(event, activity, 'end')
                                                        }
                                                    />
                                                </>
                                            )}
                                        </div>)
                                }

                                {draftIntervals
                                    .filter((interval) => interval.date === day.date)
                                    .map((interval) => (
                                        <div
                                        key={interval.date}
                                        className={
                                            draft.mode === 'erase'
                                            ? 'selection-preview erase-preview'
                                            : 'selection-preview'
                                        }
                                        style={{
                                            top: interval.startMinutes,
                                            height: interval.endMinutes - interval.startMinutes,
                                        }}
                                        />
                                ))}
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

            {draft?.mode === 'add' && (
                <form className="activity-form" onSubmit={submitActivity}>
                    <p>
                        New activity on{' '}
                        {draftIntervals.map((interval) => interval.date).join(' → ')}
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