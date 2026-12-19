import { shiftDate } from './calendarDates.js'

const slotSize = 15 // a slot is 15 minutes
const totalSlots = 96 // a day contains 96 slots

export function getSlotAtPosition(y, height) {
    const slot = Math.floor((y / height) * totalSlots)
    return Math.max(0, Math.min(totalSlots - 1, slot))
}

export function getSelectionInterval(anchorSlot, focusSlot) {
    return {
        startMinutes: Math.min(anchorSlot, focusSlot) * slotSize,
        endMinutes: (Math.max(anchorSlot, focusSlot) + 1) * slotSize,
    }
}

// Handle selection across consecutive days
export function getDatedSelection(anchor, focus) {
    if (anchor.date === focus.date) {
        return [{
        date: anchor.date,
        ...getSelectionInterval(anchor.slot, focus.slot),
        }]
    }

    const [first, last] =
        anchor.date < focus.date
        ? [anchor, focus]
        : [focus, anchor]

    if (shiftDate(first.date, 1) !== last.date) {
        throw new RangeError('Selection must use consecutive dates')
    }

    return [
        {
        date: first.date,
        startMinutes: first.slot * slotSize,
        endMinutes: 1440,
        },
        {
        date: last.date,
        startMinutes: 0,
        endMinutes: (last.slot + 1) * slotSize,
        },
    ]
}