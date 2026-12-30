import { test } from 'node:test';
import assert from 'node:assert/strict';
import { absenceByWeekday, attendanceRate, mondayOf, registersByClass, warningSigns, weeklyAttendance, worstWeekday, type RegisterRow } from '../../lib/data-hub-math';

const row = (classId: string, day: string, status: string, count: number): RegisterRow => ({ classId, day, status, count });
// 2026-02-02 is a Monday.
const rows = [
    row('a', '2026-02-02', 'PRESENT', 8), row('a', '2026-02-02', 'ABSENT', 2),
    row('a', '2026-02-06', 'PRESENT', 5), row('a', '2026-02-06', 'LATE', 1), row('a', '2026-02-06', 'ABSENT', 4),
    row('b', '2026-02-09', 'PRESENT', 9), row('b', '2026-02-09', 'EXCUSED', 1),
];

test('late counts as at school, and excused is not counted as absent', () => {
    assert.equal(attendanceRate(rows), round(23 / 30));
    assert.equal(attendanceRate([]), null);
    assert.deepEqual(absenceByWeekday(rows).map((d) => d.absent), [10, null, null, null, 40]);
});

test('weeks start on Monday, and weeks without a register are left out', () => {
    assert.equal(mondayOf('2026-02-08'), '2026-02-02');
    assert.deepEqual(weeklyAttendance(rows), [{ week: '2026-02-02', rate: 70 }, { week: '2026-02-09', rate: 90 }]);
});

test('a register is missing only on weekdays when another class took one', () => {
    const out = registersByClass(['a', 'b', 'c'], rows, [...rows.map((r) => r.day), '2026-02-07']);
    assert.deepEqual([out.get('a')!.taken, out.get('a')!.missing, out.get('a')!.last], [2, 1, '2026-02-06']);
    assert.deepEqual([out.get('b')!.taken, out.get('b')!.missing], [1, 2]);
    assert.deepEqual([out.get('c')!.taken, out.get('c')!.missing, out.get('c')!.last, out.get('c')!.attendance], [0, 3, null, null]);
});

test('warning signs', () => {
    const fine = { attendance: { attended: 8, absent: 2, total: 10 }, subjectsBelow40: 0, average: 60, change: -9.9, demerits: 2 };
    assert.deepEqual(warningSigns(fine), []);
    assert.deepEqual(
        warningSigns({ attendance: { attended: 7, absent: 3, total: 10 }, subjectsBelow40: 2, average: 35, change: -10, demerits: 3 }).map((s) => s.sign),
        ['attendance', 'marks', 'drop', 'behaviour']
    );
    // Too few days marked to judge, and no data at all.
    assert.deepEqual(warningSigns({ ...fine, attendance: { attended: 1, absent: 3, total: 4 } }), []);
    assert.deepEqual(warningSigns({ attendance: null, subjectsBelow40: 0, average: null, change: null, demerits: 0 }), []);
    // Never rounds up to the limit itself.
    assert.equal(warningSigns({ ...fine, attendance: { attended: 797, absent: 203, total: 1000 } })[0].text, 'Attendance 79%');
});

test('a weekday stands out only when clearly worse', () => {
    const days = (xs: (number | null)[]) => xs.map((absent, i) => ({ day: String(i), absent }));
    assert.deepEqual(worstWeekday(days([4, 4, 4, 4, 9])), { day: '4', absent: 9, usual: 4 });
    assert.equal(worstWeekday(days([4, 4, 5, 4, 5.5])), null);
    assert.equal(worstWeekday(days([4, null, null, null, 9])), null);
});

const round = (n: number) => Math.round(n * 1000) / 10;
