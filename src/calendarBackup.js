import { getTodayDateKey } from './calendarDates.js'

export function serializeBackup(activities) {
    return JSON.stringify(
        {
        format: 'time2plan',
        version: 1,
        activities,
        },
        null,
        2,
    )
}

export function downloadBackup(activities) {
    const json = serializeBackup(activities)
    const blob = new Blob([json], {
        type: 'application/json',
    })
    const url = URL.createObjectURL(blob)

    const link = document.createElement('a')
    link.href = url
    link.download = `time2plan-${getTodayDateKey()}.json`

    try {
        document.body.appendChild(link)
        link.click()
    } finally {
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
}

function isValidDateKey(value) {
    if (
        typeof value !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)
    ) {
        return false
    }

    const [year, month, day] = value.split('-').map(Number)
    const date = new Date(`${value}T12:00:00`)

    return (
        year >= 1 &&
        date.getFullYear() === year &&
        date.getMonth() + 1 === month &&
        date.getDate() === day
    )
}

function isQuarterHour(minutes) {
    return (
        Number.isInteger(minutes) &&
        minutes >= 0 &&
        minutes <= 1440 &&
        minutes % 15 === 0
    )
}

export function validateActivity(activity) {
    if (
        activity === null ||
        typeof activity !== 'object' ||
        Array.isArray(activity)
    ) {
        throw new Error('Activity must be an object')
    }

    const { id, name, date, startMinutes, endMinutes } = activity

    if (typeof id !== 'string' || !id.trim()) {
        throw new Error('Activity id must be nonblank text')
    }

    if (typeof name !== 'string' || !name.trim()) {
        throw new Error('Activity name must be nonblank text')
    }

    if (!isValidDateKey(date)) {
        throw new Error('Activity date must be a real YYYY-MM-DD date')
    }

    if (
        !isQuarterHour(startMinutes) ||
        !isQuarterHour(endMinutes) ||
        startMinutes >= endMinutes
    ) {
        throw new Error('Activity times must form a positive quarter-hour interval')
    }

    return { id, name, date, startMinutes, endMinutes }
}

export function parseBackup(text) {
    if (typeof text !== 'string') {
        throw new Error('Backup must be JSON text')
    }

    let backup

    try {
        backup = JSON.parse(text)
    } catch (error) {
        throw new Error('Backup is not valid JSON', {
            cause: error,
        })
    }

    if (
        backup === null ||
        typeof backup !== 'object' ||
        Array.isArray(backup)
    ) {
        throw new Error('Backup must contain an object')
    }

    if (backup.format !== 'time2plan') {
        throw new Error('This is not a Time2Plan backup')
    }

    if (backup.version !== 1) {
        throw new Error('Unsupported backup version')
    }

    if (!Array.isArray(backup.activities)) {
        throw new Error('Backup activities must be an array')
    }

    const ids = new Set()

    return backup.activities.map((record, index) => {
        let activity

        try {
        activity = validateActivity(record)
        } catch (error) {
            throw new Error(`Activity ${index + 1}: ${error.message}`, {
                cause: error,
            })
        }

        if (ids.has(activity.id)) {
            throw new Error(`Duplicate activity id: ${activity.id}`)
        }

        ids.add(activity.id)
        return activity
    })
}