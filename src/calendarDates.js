/**
 * Take in Date object,
 * return '-' separated date key
 */
function formatDateKey(date) {
    const year = String(date.getFullYear()).padStart(4, '0')
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')

    return `${year}-${month}-${day}`
}

function parseDateKey(dateKey) {
    return new Date(`${dateKey}T12:00:00`)
}

/**
 * Take in '-' separated date key,
 * return WeekDay object format used by Calendar
 */
export function getWeekDays(dateKey) {
    const monday = parseDateKey(dateKey)

    // Convert Sunday-Saturday (0-6) -> Monday-Sunday (0-6)
    const daySinceMonday = (monday.getDay() + 6) % 7
    monday.setDate(monday.getDate() - daySinceMonday)

    return Array.from({ length: 7 }, (_, offset) => {
        const date = new Date(monday)
        date.setDate(date.getDate() + offset) // get formatted date

        return {
            label: date.toLocaleDateString('en-GB', { weekday: 'long' }),
            date: formatDateKey(date),
        }
    })
}

/**
 * Change the given '-' separated date key by numberOfDays
 */
export function shiftDate(dateKey, numberOfDays) {
    const date = parseDateKey(dateKey)

    date.setDate(date.getDate() + numberOfDays)

    return formatDateKey(date)
}

export function getTodayDateKey() {
    return formatDateKey(new Date())
}