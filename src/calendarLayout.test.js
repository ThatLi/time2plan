import test from 'node:test'
import assert from 'node:assert/strict'
import { layoutDayActivities } from './calendarLayout.js'

function activities(...intervals) {
  return intervals.map(([startMinutes, endMinutes], index) =>
    Object.freeze({ id: String(index), startMinutes, endMinutes }))
}

const cases = [
  ['empty day', [], []],
  ['single entry', [[540, 600]], [[0, 1]]],
  ['separate and touching entries', [[0, 15], [15, 30], [1425, 1440]], [[0, 1], [0, 1], [0, 1]]],
  ['partial overlap', [[540, 600], [570, 630]], [[0, 2], [1, 2]]],
  ['identical intervals', [[540, 600], [540, 600], [540, 600]], [[0, 3], [1, 3], [2, 3]]],
  ['nested intervals reuse lanes', [[480, 720], [510, 540], [540, 570]], [[0, 2], [1, 2], [1, 2]]],
  ['overlap chain uses peak concurrency', [[480, 540], [510, 570], [540, 600]], [[0, 2], [1, 2], [0, 2]]],
  ['independent groups have independent widths', [[0, 60], [15, 45], [120, 135]], [[0, 2], [1, 2], [0, 1]]],
]

for (const [name, intervals, expected] of cases) {
  test(name, () => {
    const source = Object.freeze(activities(...intervals))
    assert.deepEqual(layoutDayActivities(source).map(({ lane, laneCount }) => [lane, laneCount]), expected)
  })
}

test('layout is independent of input order and preserves records', () => {
  const source = activities([480, 600], [510, 540], [600, 660])
  const expected = layoutDayActivities(source)
  assert.deepEqual(layoutDayActivities([...source].reverse()), expected)
  assert.deepEqual(expected.map(({ activity }) => activity), source)
})

test('resizing into and out of an overlap recalculates widths', () => {
  const source = activities([480, 540], [540, 600])
  assert.deepEqual(layoutDayActivities(source).map((entry) => entry.laneCount), [1, 1])
  const resized = [{ ...source[0], endMinutes: 555 }, source[1]]
  assert.deepEqual(layoutDayActivities(resized).map((entry) => entry.laneCount), [2, 2])
})
