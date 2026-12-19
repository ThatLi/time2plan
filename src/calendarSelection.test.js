import test from 'node:test'
import assert from 'node:assert/strict'
import { getDatedSelection } from './calendarSelection.js'

const cases = [
    [
        'same day',
        ['2026-12-15', 36],
        ['2026-12-15', 41],
        [['2026-12-15', 540, 630]],
    ],
    [
        'same day reversed',
        ['2026-12-15', 41],
        ['2026-12-15', 36],
        [['2026-12-15', 540, 630]],
    ],
    [
        'single slot',
        ['2026-12-15', 36],
        ['2026-12-15', 36],
        [['2026-12-15', 540, 555]],
    ],
    [
        'across midnight',
        ['2026-12-15', 88],
        ['2026-12-16', 3],
        [
        ['2026-12-15', 1320, 1440],
        ['2026-12-16', 0, 60],
        ],
    ],
    [
        'across midnight reversed',
        ['2026-12-16', 3],
        ['2026-12-15', 88],
        [
        ['2026-12-15', 1320, 1440],
        ['2026-12-16', 0, 60],
        ],
    ],
    [
        'year boundary',
        ['2026-12-31', 95],
        ['2027-01-01', 0],
        [
        ['2026-12-31', 1425, 1440],
        ['2027-01-01', 0, 15],
        ],
    ],
    [
        'leap day',
        ['2028-02-29', 95],
        ['2028-03-01', 0],
        [
        ['2028-02-29', 1425, 1440],
        ['2028-03-01', 0, 15],
        ],
    ],
    ]

function endpoint([date, slot]) {
    return Object.freeze({ date, slot })
}

for (const [name, anchor, focus, expected] of cases) {
    test(name, () => {
        assert.deepStrictEqual(
            getDatedSelection(endpoint(anchor), endpoint(focus)),
            expected.map(([date, startMinutes, endMinutes]) => ({
                date,
                startMinutes,
                endMinutes,
            })),
        )
    })
}

test('rejects nonconsecutive dates', () => {
    assert.throws(
        () => getDatedSelection(
        endpoint(['2026-12-15', 88]),
        endpoint(['2026-12-17', 3]),
        ),
        RangeError,
    )
})