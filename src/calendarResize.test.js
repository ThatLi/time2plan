import test from 'node:test'
import assert from 'node:assert/strict'
import { resizeInterval } from './calendarIntervals.js'

const cases = [
    ['extend start', 'start', 510, [510, 630]],
    ['shorten start', 'start', 570, [570, 630]],
    ['shorten end', 'end', 600, [540, 600]],
    ['extend end', 'end', 660, [540, 660]],
    ['snap down', 'end', 637, [540, 630]],
    ['snap up', 'end', 638, [540, 645]],
    ['halfway snaps later', 'end', 637.5, [540, 645]],
    ['stop at midnight', 'start', -30, [0, 630]],
    ['stop at day end', 'end', 1500, [540, 1440]],
    ['start cannot cross end', 'start', 660, [615, 630]],
    ['end cannot cross start', 'end', 510, [540, 555]],
    ['unchanged boundary', 'start', 540, [540, 630]],
]

for (const [name, boundary, minutes, expected] of cases) {
    test(name, () => {
        const original = Object.freeze({
        startMinutes: 540,
        endMinutes: 630,
        })

        assert.deepStrictEqual(
        resizeInterval(original, boundary, minutes),
        {
            startMinutes: expected[0],
            endMinutes: expected[1],
        },
        )
    })
}