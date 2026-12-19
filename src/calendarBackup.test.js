import test from 'node:test'
import assert from 'node:assert/strict'
import {
    validateActivity,
    serializeBackup,
    parseBackup,
} from './calendarBackup.js'

const valid = Object.freeze({
    id: 'activity-1',
    name: 'Study "计划"',
    date: '2026-12-14',
    startMinutes: 540,
    endMinutes: 630,
})

test('accepts a valid activity without changing it', () => {
    const result = validateActivity(valid)

    assert.deepStrictEqual(result, valid)
    assert.notStrictEqual(result, valid)
})

test('returns only activity fields', () => {
    assert.deepStrictEqual(
        validateActivity({ ...valid, selected: true }),
        valid,
    )
})

test('accepts a full-day interval', () => {
    const activity = {
        ...valid,
        startMinutes: 0,
        endMinutes: 1440,
    }

    assert.deepStrictEqual(validateActivity(activity), activity)
})

test('accepts a real leap day', () => {
    const activity = { ...valid, date: '2028-02-29' }

    assert.deepStrictEqual(validateActivity(activity), activity)
})

const invalidCases = [
    ['null record', null],
    ['array record', []],
    ['missing id', { ...valid, id: undefined }],
    ['blank id', { ...valid, id: ' ' }],
    ['missing name', { ...valid, name: undefined }],
    ['blank name', { ...valid, name: ' \t ' }],
    ['date format', { ...valid, date: '14/12/2026' }],
    ['impossible day', { ...valid, date: '2026-02-30' }],
    ['non-leap February', { ...valid, date: '2026-02-29' }],
    ['numeric string', { ...valid, startMinutes: '540' }],
    ['off-grid time', { ...valid, startMinutes: 541 }],
    ['negative time', { ...valid, startMinutes: -15 }],
    ['past day end', { ...valid, endMinutes: 1455 }],
    ['zero duration', { ...valid, endMinutes: 540 }],
    ['reversed interval', { ...valid, endMinutes: 525 }],
    ['fractional time', { ...valid, startMinutes: 540.5 }],
]

for (const [name, activity] of invalidCases) {
    test(`rejects ${name}`, () => {
        assert.throws(() => validateActivity(activity), Error)
    })
}

function envelope(activities) {
    return {
        format: 'time2plan',
        version: 1,
        activities,
    }
}

test('exported backup parses back to the same activities', () => {
    assert.deepStrictEqual(
        parseBackup(serializeBackup([valid])),
        [valid],
    )
})

test('accepts an empty calendar', () => {
    assert.deepStrictEqual(parseBackup(serializeBackup([])), [])
})

test('allows overlapping activities with identical names', () => {
    const activities = [
        valid,
        { ...valid, id: 'activity-2' },
    ]

    assert.deepStrictEqual(
        parseBackup(serializeBackup(activities)),
        activities,
    )
})

test('rejects malformed JSON', () => {
    assert.throws(() => parseBackup('{'), Error)
})

test('rejects non-text input', () => {
    assert.throws(() => parseBackup(envelope([])), Error)
})

const invalidBackups = [
    ['null', null],
    ['array', []],
    ['number', 42],
    ['wrong format', { ...envelope([]), format: 'other' }],
    ['missing format', { version: 1, activities: [] }],
    ['unsupported version', { ...envelope([]), version: 2 }],
    ['string version', { ...envelope([]), version: '1' }],
    ['missing activities', { format: 'time2plan', version: 1 }],
    ['non-array activities', { ...envelope([]), activities: {} }],
    [
        'invalid activity after a valid record',
        envelope([
        valid,
        { ...valid, id: 'activity-2', endMinutes: 500 },
        ]),
    ],
    [
        'duplicate ids',
        envelope([
        valid,
        { ...valid, name: 'Different activity' },
        ]),
    ],
]

for (const [name, backup] of invalidBackups) {
    test(`rejects backup with ${name}`, () => {
        assert.throws(
        () => parseBackup(JSON.stringify(backup)),
        Error,
        )
    })
}