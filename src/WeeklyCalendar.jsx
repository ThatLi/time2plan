import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getWeekDays, shiftDate, getTodayDateKey, isValidDateKey, MIN_DATE, MAX_DATE } from './calendarDates.js'
import { resizeInterval } from './calendarIntervals.js'
import { layoutDayActivities } from './calendarLayout.js'
import { getSlotAtPosition, getSelectionInterval, getDatedSelection } from './calendarSelection.js'

const hours = Array.from({ length: 24 }, (_, hour) => hour)

function formatTime(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

function getPointerMinutes(event, column = event.currentTarget) {
  return (event.clientY - column.getBoundingClientRect().top) / column.clientHeight * 1440
}

function getPointerSlot(event) {
  const column = event.currentTarget
  return getSlotAtPosition(event.clientY - column.getBoundingClientRect().top, column.clientHeight)
}

function getAddFocus(event, draft) {
  const column = document.elementFromPoint(event.clientX, event.clientY)?.closest('.day-column')
  if (!column || column.parentElement !== event.currentTarget.parentElement) return null
  const date = column.dataset.date
  if (!isValidDateKey(date) || ![shiftDate(draft.date, -1), draft.date, shiftDate(draft.date, 1)].includes(date)) return null
  return {
    date,
    slot: getSlotAtPosition(event.clientY - column.getBoundingClientRect().top, column.clientHeight),
  }
}

function WeeklyCalendar({ controlsContainer, activities, onCreateActivities, onRenameActivity, onEraseActivityTime, onResizeActivity }) {
  const [selectedDate, setSelectedDate] = useState(getTodayDateKey)
  const [showBoundaryDays, setShowBoundaryDays] = useState(false)
  const [draft, setDraft] = useState(null)
  const [activityName, setActivityName] = useState('')
  const [editedName, setEditedName] = useState('')
  const [selectedActivityId, setSelectedActivityId] = useState(null)
  const [mode, setMode] = useState('add')
  const [resizeDraft, setResizeDraft] = useState(null)
  // Capture belongs to one physical pointer, independent of React rendering.
  const gesture = useRef(null)
  const calendar = useRef(null)
  const fitCalendar = useRef(null)

  useLayoutEffect(() => {
    const element = calendar.current
    const headings = element.querySelector('.weekday-headings')
    const scroll = element.querySelector('.calendar-scroll')
    // Keep coordinates stable until an active drag finishes, then fit the new space.
    const fitHours = () => {
      if (gesture.current) return
      const available = scroll.clientHeight - headings.getBoundingClientRect().height
      const dayHeight = Math.max(24, Math.floor(available * 24 / 14))
      element.style.setProperty('--day-height', `${dayHeight}px`)
      element.style.setProperty('--hour-height', `${dayHeight / 24}px`)
    }
    fitCalendar.current = fitHours
    const observer = new ResizeObserver(fitHours)
    observer.observe(element)
    observer.observe(headings)
    observer.observe(scroll)
    fitHours()
    // Start at 08:00 after fitting the grid. The sticky headings remain visible;
    // later fits preserve the user's scroll position rather than resetting it.
    scroll.scrollTop = element.querySelector('.day-column').clientHeight * 8 / 24
    return () => {
      observer.disconnect()
      fitCalendar.current = null
    }
  }, [])

  const days = getWeekDays(selectedDate)
  const previousDate = shiftDate(selectedDate, -7)
  const nextDate = shiftDate(selectedDate, 7)
  const before = shiftDate(days[0].date, -1)
  const lastAvailable = days.filter((day) => day.available).at(-1)
  const after = shiftDate(lastAvailable.date, 1)
  const visibleDays = showBoundaryDays ? [
    ...(isValidDateKey(before) ? [{ label: 'Sunday', date: before, available: true, context: 'Previous week' }] : []),
    ...days,
    ...(days[6].available && isValidDateKey(after) ? [{ label: 'Monday', date: after, available: true, context: 'Next week' }] : []),
  ] : days

  const selectedActivity = activities.find((activity) => activity.id === selectedActivityId) ?? null
  const draftIntervals = !draft ? [] : draft.mode === 'add'
    ? getDatedSelection({ date: draft.date, slot: draft.anchorSlot }, { date: draft.focusDate, slot: draft.focusSlot })
    : [{ date: draft.date, ...getSelectionInterval(draft.anchorSlot, draft.focusSlot) }]

  function releaseGesture() {
    const current = gesture.current
    gesture.current = null
    if (current?.column.hasPointerCapture(current.id)) current.column.releasePointerCapture(current.id)
    if (current) requestAnimationFrame(() => fitCalendar.current?.())
  }

  function cancelSelection() {
    releaseGesture()
    setDraft(null)
    setResizeDraft(null)
    setActivityName('')
  }

  function changeDate(date) {
    if (!isValidDateKey(date)) return
    cancelSelection()
    setSelectedActivityId(null)
    setEditedName('')
    setSelectedDate(date)
  }

  function changeMode(nextMode) {
    cancelSelection()
    setMode(nextMode)
  }

  function capture(event, column) {
    column.setPointerCapture(event.pointerId)
    gesture.current = { id: event.pointerId, column }
  }

  function isOurPointer(event) {
    return gesture.current?.id === event.pointerId && event.currentTarget.hasPointerCapture(event.pointerId)
  }

  function startSelection(event, date) {
    if (event.button !== 0 || !event.isPrimary || gesture.current || !isValidDateKey(date)) return
    if (mode === 'erase' && (!selectedActivity || selectedActivity.date !== date)) return
    cancelSelection()
    if (mode === 'add') {
      setSelectedActivityId(null)
      setEditedName('')
    }
    const slot = getPointerSlot(event)
    capture(event, event.currentTarget)
    setDraft({ date, anchorSlot: slot, focusDate: date, focusSlot: slot, mode, activityId: mode === 'erase' ? selectedActivity.id : null })
  }

  function updateSelection(event) {
    if (!isOurPointer(event)) return
    if (resizeDraft) {
      const minutes = getPointerMinutes(event) - resizeDraft.pointerOffset
      setResizeDraft((current) => current ? { ...current, minutes } : current)
    } else if (draft?.mode === 'add') {
      const focus = getAddFocus(event, draft)
      if (focus) setDraft((current) => current ? { ...current, focusDate: focus.date, focusSlot: focus.slot } : current)
    } else {
      const slot = getPointerSlot(event)
      setDraft((current) => current ? { ...current, focusSlot: slot } : current)
    }
  }

  function finishSelection(event) {
    if (!isOurPointer(event)) return
    // Clear our pointer marker before release triggers lostpointercapture.
    releaseGesture()
    if (resizeDraft) {
      onResizeActivity(resizeDraft.activity.id, resizeDraft.boundary, getPointerMinutes(event) - resizeDraft.pointerOffset)
      setResizeDraft(null)
    } else if (draft?.mode === 'add') {
      const focus = getAddFocus(event, draft)
      if (focus) setDraft({ ...draft, focusDate: focus.date, focusSlot: focus.slot })
    } else if (draft) {
      onEraseActivityTime(draft.activityId, draft.date, getSelectionInterval(draft.anchorSlot, getPointerSlot(event)))
      cancelSelection()
      setSelectedActivityId(null)
    }
  }

  function startResize(event, activity, boundary) {
    event.stopPropagation()
    if (event.button !== 0 || !event.isPrimary || gesture.current) return
    const column = event.currentTarget.closest('.day-column')
    const minutes = boundary === 'start' ? activity.startMinutes : activity.endMinutes
    cancelSelection()
    capture(event, column)
    setResizeDraft({ activity, boundary, minutes, pointerOffset: getPointerMinutes(event, column) - minutes })
  }

  function submitActivity(event) {
    event.preventDefault()
    const name = activityName.trim()
    if (!draft || draft.mode !== 'add' || !name || gesture.current) return
    onCreateActivities(draftIntervals.map((interval) => ({ ...interval, name })))
    cancelSelection()
  }

  function submitRename(event) {
    event.preventDefault()
    const name = editedName.trim()
    if (!selectedActivity || !name) return
    onRenameActivity(selectedActivity.id, name)
    setEditedName(name)
  }

  const controls = (
    <>
      <div role="group" aria-label="Calendar mode">
        <button type="button" aria-pressed={mode === 'add'} onClick={() => changeMode('add')}>Add</button>
        <button type="button" aria-pressed={mode === 'erase'} onClick={() => changeMode('erase')}>Erase</button>
      </div>
      <p>{mode === 'add' ? 'Add mode: drag to select time for a new activity.' : 'Erase mode: click an activity name, then drag on its date to erase time.'}</p>
      <div className="calendar-navigation">
        <button type="button" disabled={!isValidDateKey(previousDate)} onClick={() => changeDate(previousDate)}>Previous Week</button>
        <button type="button" onClick={() => changeDate(getTodayDateKey())}>Today</button>
        <button type="button" disabled={!isValidDateKey(nextDate)} onClick={() => changeDate(nextDate)}>Next Week</button>
        <label>Go to date:{' '}
          <input type="date" min={MIN_DATE} max={MAX_DATE} value={selectedDate} onChange={(event) => {
            if (event.target.validity.valid) changeDate(event.target.value)
          }} />
        </label>
      </div>
      <label>
        <input type="checkbox" checked={showBoundaryDays} disabled={draft !== null || resizeDraft !== null}
          onChange={(event) => setShowBoundaryDays(event.target.checked)} />
        {' '}Show boundary days
      </label>
    </>
  )

  return (
    <>
      {controlsContainer && createPortal(controls, controlsContainer)}
      <section ref={calendar} className="weekly-calendar" aria-label="Weekly calendar">
        <div className="calendar-scroll">
          <div className="calendar-grid" style={{ '--day-count': visibleDays.length, '--calendar-min-width': `${64 + visibleDays.length * 100}px` }}>
            <div className="weekday-headings">
              <span>Time</span>
              {visibleDays.map((day) => (
                <h3 key={day.date} className={day.context ? 'boundary-day' : undefined}>
                  {day.available ? <time dateTime={day.date}>{day.date}</time> : <small>Outside date range</small>}<br />
                  {day.label}
                  {day.context && <small className="boundary-label">{day.context}</small>}
                </h3>
              ))}
            </div>
            <div className="calendar-body">
              <div className="time-labels">
                {hours.map((hour) => <div className="time-label" key={hour}>{String(hour).padStart(2, '0')}:00</div>)}
                <div className="end-time">24:00</div>
              </div>
              {visibleDays.map((day) => (
                <div key={day.date} data-date={day.date} aria-disabled={!day.available}
                  className={`day-column${day.context ? ' boundary-day' : ''}${!day.available ? ' unavailable-day' : ''}`}
                  onPointerDown={(event) => startSelection(event, day.date)} onPointerMove={updateSelection} onPointerUp={finishSelection}
                  onPointerCancel={(event) => { if (gesture.current?.id === event.pointerId) cancelSelection() }}
                  onLostPointerCapture={(event) => {
                    if (gesture.current?.id === event.pointerId && gesture.current.column === event.currentTarget) cancelSelection()
                  }}>
                  {layoutDayActivities(activities.filter((activity) => activity.date === day.date).map((activity) =>
                    resizeDraft?.activity.id === activity.id
                      ? resizeInterval(resizeDraft.activity, resizeDraft.boundary, resizeDraft.minutes) : activity
                  )).map(({ activity, lane, laneCount }) => {
                    const interval = activity
                    return (
                      <div key={activity.id} className={`activity${selectedActivityId === activity.id ? ' activity-selected' : ''}`}
                        title={`${activity.name}: ${formatTime(interval.startMinutes)}–${formatTime(interval.endMinutes)}`}
                        style={{ top: `${interval.startMinutes / 1440 * 100}%`, height: `${(interval.endMinutes - interval.startMinutes) / 1440 * 100}%`,
                          left: `calc(${lane / laneCount * 100}% + 2px)`, width: `calc(${100 / laneCount}% - 4px)` }}>
                        <button type="button" className="activity-name" aria-pressed={selectedActivityId === activity.id}
                          onPointerDown={(event) => event.stopPropagation()} onClick={() => {
                            cancelSelection()
                            setSelectedActivityId(activity.id)
                            setEditedName(activity.name)
                          }}>{activity.name}</button>
                        {selectedActivityId === activity.id && mode === 'add' && <>
                          <div className="resize-handle resize-start" role="separator" aria-orientation="horizontal"
                            aria-label={`Start of ${activity.name}`} title="Drag to change start time"
                            onPointerDown={(event) => startResize(event, activity, 'start')} />
                          <div className="resize-handle resize-end" role="separator" aria-orientation="horizontal"
                            aria-label={`End of ${activity.name}`} title="Drag to change end time"
                            onPointerDown={(event) => startResize(event, activity, 'end')} />
                        </>}
                      </div>
                    )
                  })}
                  {draftIntervals.filter((interval) => interval.date === day.date).map((interval) => (
                    <div key={interval.date} className={`selection-preview${draft.mode === 'erase' ? ' erase-preview' : ''}`}
                      style={{ top: `${interval.startMinutes / 1440 * 100}%`, height: `${(interval.endMinutes - interval.startMinutes) / 1440 * 100}%` }} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
        {selectedActivity && (
          <form className="activity-form" onSubmit={submitRename}>
            <p>Selected: <strong>{selectedActivity.name}</strong>{' — '}
              <time dateTime={selectedActivity.date}>{selectedActivity.date}</time>{' '}
              {formatTime(selectedActivity.startMinutes)}–{formatTime(selectedActivity.endMinutes)}
            </p>
            <label>Edit name:{' '}<input name="editedName" type="text" value={editedName} required onChange={(event) => setEditedName(event.target.value)} /></label>
            <button type="submit" disabled={!editedName.trim()}>Save name</button>
            <button type="button" onClick={() => setEditedName(selectedActivity.name)}>Discard edits</button>
            <button type="button" onClick={() => { cancelSelection(); setSelectedActivityId(null) }}>Clear selection</button>
          </form>
        )}
        {draft?.mode === 'add' && (
          <form className="activity-form" onSubmit={submitActivity}>
            <p>New activity on {draftIntervals.map((interval) => `${interval.date} ${formatTime(interval.startMinutes)}–${formatTime(interval.endMinutes)}`).join(' → ')}</p>
            <label>Activity name:{' '}<input name="activityName" type="text" value={activityName} required onChange={(event) => setActivityName(event.target.value)} /></label>
            <button type="submit" disabled={!activityName.trim()}>Add activity</button>
            <button type="button" onClick={cancelSelection}>Cancel</button>
          </form>
        )}
      </section>
    </>
  )
}

export default WeeklyCalendar
