import test from 'node:test'
import assert from 'node:assert/strict'
import { getWeekDays, shiftDate, isValidDateKey, MIN_DATE, MAX_DATE } from './calendarDates.js'
import process from 'node:process'
import { validateActivity } from './calendarBackup.js'

const shifts = [
    ['0099-12-31', 1, '0100-01-01'],
    ['0100-01-01', -1, '0099-12-31'],
    ['0004-02-28', 1, '0004-02-29'],
    ['0100-02-28', 1, '0100-03-01'],
    ['2000-02-28', 1, '2000-02-29'],
]

for (const [date, offset, expected] of shifts) {
    test(`shifts ${date} by ${offset} day`, () => {
        assert.equal(shiftDate(date, offset), expected)
    })
}

test('generates a week across year 0099 to 0100', () => {
    assert.deepStrictEqual(
        getWeekDays('0099-12-30').map((day) => day.date),
        [
        '0099-12-28',
        '0099-12-29',
        '0099-12-30',
        '0099-12-31',
        '0100-01-01',
        '0100-01-02',
        '0100-01-03',
        ],
    )
})

test('date-only arithmetic and backup validation do not lose civil dates skipped in a timezone', () => {
  const previous = process.env.TZ
  try {
    process.env.TZ = 'Pacific/Apia'
    assert.equal(isValidDateKey('2011-12-30'), true)
    assert.equal(shiftDate('2011-12-29', 1), '2011-12-30')
    assert.equal(shiftDate('2011-12-30', 1), '2011-12-31')
    assert.deepEqual(getWeekDays('2011-12-30').map((day) => day.date), [
      '2011-12-26', '2011-12-27', '2011-12-28', '2011-12-29',
      '2011-12-30', '2011-12-31', '2012-01-01',
    ])
    assert.equal(validateActivity({ id: 'skipped', name: 'Civil date', date: '2011-12-30', startMinutes: 0, endMinutes: 15 }).date, '2011-12-30')
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
})

test('calendar date range and invalid inputs are explicit', () => {
  assert.equal(isValidDateKey(MIN_DATE), true)
  assert.equal(isValidDateKey(MAX_DATE), true)
  for (const value of ['0000-12-31', '10000-01-01', '2026-02-30', '', null]) {
    assert.equal(isValidDateKey(value), false)
    assert.throws(() => getWeekDays(value), RangeError)
  }
})

test('the final week has seven headings but out-of-range dates are unavailable', () => {
  const days = getWeekDays(MAX_DATE)
  assert.equal(days.length, 7)
  assert.equal(days[4].date, MAX_DATE)
  assert.equal(days[4].available, true)
  assert.equal(days[5].available, false)
  assert.equal(days[6].available, false)
  assert.equal(getWeekDays(MIN_DATE)[0].date, MIN_DATE)
})
