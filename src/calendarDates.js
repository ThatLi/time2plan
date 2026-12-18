/**
 * Take in Date object,
 * return '-' separated date key
 */
function formatDateKey(date) {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')

    return `${year}-${month}-${day}`
}

/**
 * Take in '-' separated date key,
 * return WeekDay object format used by Calendar
 */
export function getWeekDays(dateKey) {
    const [year, month, day] = dateKey.split('-').map(Number)
    const monday = new Date(year, month - 1, day, 12) // month from 0, noon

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
    const [year, month, day] = dateKey.split('-').map(Number)
    const date = new Date(year, month - 1, day, 12)

    date.setDate(date.getDate() + numberOfDays)

    return formatDateKey(date)
}

export function getTodayDateKey() {
    return formatDateKey(new Date())
}