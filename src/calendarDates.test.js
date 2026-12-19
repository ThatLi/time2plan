import test from 'node:test'
import assert from 'node:assert/strict'
import { getWeekDays, shiftDate } from './calendarDates.js'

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