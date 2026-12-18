/**
 * Return the resulting interval after an erase action
 */
export function subtractInterval(interval, erased) {
    const start = interval.startMinutes
    const end = interval.endMinutes

    if (
        erased.endMinutes <= start ||
        erased.startMinutes >= end
    ) {
        return [{ ...interval }]
    }

    const remaining = []

    if (erased.startMinutes > start) {
        remaining.push({
            startMinutes: start,
            endMinutes: erased.startMinutes,
        })
    }

    if (erased.endMinutes < end) {
        remaining.push({
            startMinutes: erased.endMinutes,
            endMinutes: end,
        })
    }

    return remaining
}