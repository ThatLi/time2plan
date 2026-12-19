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

export function resizeInterval(interval, boundary, minutes) {
    const snapped = Math.round(minutes / 15) * 15

    if (boundary === 'start') {
        return {
            ...interval,
            startMinutes: Math.max(
                0,
                Math.min(snapped, interval.endMinutes - 15),
            ),
        }
    }

    if (boundary === 'end') {
        return {
            ...interval,
            endMinutes: Math.min(
                1440,
                Math.max(snapped, interval.startMinutes + 15),
            ),
        }
    }

    throw new Error(`Unknown boundary: ${boundary}`)
}
