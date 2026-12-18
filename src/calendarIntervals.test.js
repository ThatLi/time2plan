import test from 'node:test'
import assert from 'node:assert/strict'
import { subtractInterval } from './calendarIntervals.js'

function interval(startMinutes, endMinutes) {
    return { startMinutes, endMinutes }
}

const cases = [
    ['before', [540, 630], [480, 525], [[540, 630]]],
    ['touches start', [540, 630], [480, 540], [[540, 630]]],
    ['touches end', [540, 630], [630, 660], [[540, 630]]],
    ['after', [540, 630], [645, 660], [[540, 630]]],
    ['trim start', [540, 630], [525, 570], [[570, 630]]],
    ['trim end', [540, 630], [600, 660], [[540, 600]]],
    ['split', [540, 630], [570, 600], [[540, 570], [600, 630]]],
    ['exact removal', [540, 630], [540, 630], []],
    ['covers activity', [540, 630], [525, 645], []],
    ['first slot', [0, 30], [0, 15], [[15, 30]]],
    ['last slot', [1410, 1440], [1425, 1440], [[1410, 1425]]],
    ['full day', [0, 1440], [0, 1440], []],
]

for (const [name, original, erased, expected] of cases) {
    test(name, () => {
        const source = Object.freeze(interval(...original))
        const removal = Object.freeze(interval(...erased))

        assert.deepStrictEqual(
        subtractInterval(source, removal),
        expected.map(([start, end]) => interval(start, end)),
        )
    })
}