/** Parent-teacher meeting slot maths. No database code, so it can be tested. */

export type SlotWindow = { start: Date; end: Date; slotMinutes: number };

/** Every slot start in a session. */
export function slotStarts(w: SlotWindow): Date[] {
    const out: Date[] = [];
    const ms = w.slotMinutes * 60_000;
    for (let t = w.start.getTime(); t + ms <= w.end.getTime(); t += ms) out.push(new Date(t));
    return out;
}

/**
 * Moves bookings to a rescheduled session. Each booking keeps its place in the order of slots
 * (the 3rd slot stays the 3rd); bookings past the new last slot are cancelled.
 */
export function rescheduleBookings(
    old: { start: Date; slotMinutes: number },
    next: SlotWindow,
    bookings: { id: string; start: Date }[],
): { moved: { id: string; start: Date; end: Date }[]; cancelled: string[] } {
    const slots = slotStarts(next);
    const ms = next.slotMinutes * 60_000;
    const taken = new Set<number>();
    const moved: { id: string; start: Date; end: Date }[] = [];
    const cancelled: string[] = [];
    const sorted = [...bookings].sort((a, b) => a.start.getTime() - b.start.getTime());
    for (const b of sorted) {
        let i = Math.max(0, Math.round((b.start.getTime() - old.start.getTime()) / (old.slotMinutes * 60_000)));
        while (taken.has(i) && i < slots.length) i++;
        if (i >= slots.length) {
            cancelled.push(b.id);
            continue;
        }
        taken.add(i);
        moved.push({ id: b.id, start: slots[i], end: new Date(slots[i].getTime() + ms) });
    }
    return { moved, cancelled };
}
