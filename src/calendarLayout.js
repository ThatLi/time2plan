// Layout one date at a time. Intervals include their start and exclude their end,
// so entries that meet at a boundary can reuse a lane.
export function layoutDayActivities(activities) {
  const sorted = [...activities].sort((a, b) =>
    a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes || a.id.localeCompare(b.id))
  const result = []
  let group = []
  let groupEnd = 0
  let laneEnds = []

  function finishGroup() {
    for (const entry of group) result.push({ ...entry, laneCount: laneEnds.length })
    group = []
    laneEnds = []
  }

  for (const activity of sorted) {
    if (group.length && activity.startMinutes >= groupEnd) finishGroup()

    let lane = laneEnds.findIndex((end) => end <= activity.startMinutes)
    if (lane === -1) lane = laneEnds.length
    laneEnds[lane] = activity.endMinutes
    group.push({ activity, lane })
    groupEnd = group.length === 1 ? activity.endMinutes : Math.max(groupEnd, activity.endMinutes)
  }
  finishGroup()
  return result
}
