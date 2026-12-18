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