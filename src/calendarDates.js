/** Calendar dates are civil dates, not instants in the computer's timezone. */
function formatDateKey(date) {
  const year = String(date.getUTCFullYear()).padStart(4, '0')
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export const MIN_DATE = '0001-01-01'
export const MAX_DATE = '9999-12-31'

export function isValidDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < MIN_DATE || value > MAX_DATE) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && formatDateKey(date) === value
}

function parseDateKey(dateKey) {
  if (!isValidDateKey(dateKey)) throw new RangeError('Choose a real date between 0001-01-01 and 9999-12-31')
  return new Date(`${dateKey}T00:00:00Z`)
}

export function getWeekDays(dateKey) {
  const monday = parseDateKey(dateKey)
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7)
  return Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(monday)
    date.setUTCDate(date.getUTCDate() + offset)
    const key = formatDateKey(date)
    return {
      label: date.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }),
      date: key,
      available: isValidDateKey(key),
    }
  })
}

export function shiftDate(dateKey, numberOfDays) {
  if (!Number.isInteger(numberOfDays)) throw new RangeError('Day offset must be an integer')
  const date = parseDateKey(dateKey)
  date.setUTCDate(date.getUTCDate() + numberOfDays)
  return formatDateKey(date)
}

export function getTodayDateKey() {
  const date = new Date()
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
