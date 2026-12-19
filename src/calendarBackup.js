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