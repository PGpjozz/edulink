import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateTimetables, emptyGrid } from '../../lib/timetable/generate';
import { findIssues } from '../../lib/timetable/validate';
import { DEFAULT_TIMETABLE_CONFIG, fromStored, parseTimetableConfig, toStored } from '../../lib/timetable/config';
import type { ClassGrid, Requirement, TimetableConfig } from '../../lib/timetable/types';

const config: TimetableConfig = DEFAULT_TIMETABLE_CONFIG; // 5 days x 8 lessons = 40

function req(classId: string, subject: string, teacher: string | null, perWeek: number): Requirement {
    return {
        classId,
        className: classId,
        subjectId: `${classId}-${subject}`,
        subjectName: subject,
        teacherProfileId: teacher,
        teacherName: teacher,
        perWeek,
    };
}

function count(grid: ClassGrid, subjectId: string) {
    return Object.values(grid).flat().filter((l) => l?.subjectId === subjectId).length;
}

function maxPerDay(grid: ClassGrid, subjectId: string) {
    return Math.max(...Object.values(grid).map((row) => row.filter((l) => l?.subjectId === subjectId).length));
}

describe('Timetable generator', () => {
    it('fills a small school with no teacher in two places at once', () => {
        const requirements = [
            req('8A', 'Maths', 'peter', 5), req('8A', 'English', 'linda', 5), req('8A', 'Science', 'johannes', 4), req('8A', 'LO', 'linda', 2),
            req('9A', 'Maths', 'peter', 5), req('9A', 'English', 'linda', 5), req('9A', 'Science', 'johannes', 4), req('9A', 'LO', 'linda', 2),
        ];
        const result = generateTimetables({ config, classIds: ['8A', '9A'], requirements, existing: {}, seed: 1 });

        assert.equal(result.unplaced.length, 0);
        assert.deepEqual(findIssues(config, result.grids, requirements), []);
        for (const r of requirements) {
            assert.equal(count(result.grids[r.classId], r.subjectId), r.perWeek);
            // 5 or fewer lessons in a 5-day week: at most one a day.
            assert.equal(maxPerDay(result.grids[r.classId], r.subjectId), 1, `${r.subjectId} repeats on a day`);
        }
    });

    it('uses double periods when a subject has more lessons than days', () => {
        const requirements = [req('10A', 'Maths', 't1', 7), req('10A', 'English', 't2', 5)];
        const result = generateTimetables({ config, classIds: ['10A'], requirements, existing: {}, seed: 3 });
        const grid = result.grids['10A'];
        assert.equal(count(grid, '10A-Maths'), 7);
        for (const row of Object.values(grid)) {
            const idx = row.flatMap((l, i) => (l?.subjectId === '10A-Maths' ? [i] : []));
            assert.ok(idx.length <= 2, 'never three Maths lessons in a day');
            if (idx.length === 2) assert.equal(idx[1] - idx[0], 1, 'two Maths lessons on a day sit together');
        }
    });

    it('keeps locked lessons and other classes where they are', () => {
        const locked = emptyGrid(config);
        locked.Monday[0] = { subjectId: '8A-Maths', subjectName: 'Maths', teacherProfileId: 'peter', teacherName: 'peter', locked: true };
        const other = emptyGrid(config);
        other.Tuesday[2] = { subjectId: '9A-Maths', subjectName: 'Maths', teacherProfileId: 'peter', teacherName: 'peter' };

        const requirements = [req('8A', 'Maths', 'peter', 5)];
        const result = generateTimetables({
            config, classIds: ['8A'], requirements, existing: { '8A': locked, '9A': other }, seed: 5,
        });
        assert.equal(result.grids['8A'].Monday[0]?.locked, true);
        assert.equal(result.grids['8A'].Tuesday[2], null, 'Peter is with 9A then');
        assert.equal(count(result.grids['8A'], '8A-Maths'), 5);
        assert.equal(result.grids['9A'], undefined, 'only the classes asked for are returned');
    });

    it('reports what cannot fit instead of double-booking', () => {
        // One teacher, two classes, 25 lessons each: 50 lessons in a 40-period week.
        const requirements = [req('8A', 'Maths', 'peter', 25), req('9A', 'Maths', 'peter', 25)];
        const result = generateTimetables({ config, classIds: ['8A', '9A'], requirements, existing: {}, seed: 7, attempts: 5 });
        const missing = result.unplaced.reduce((n, u) => n + u.missing, 0);
        assert.equal(missing, 10);
        assert.ok(result.unplaced.every((u) => u.reason.includes('peter')));
        assert.equal(findIssues(config, result.grids, requirements).filter((i) => i.kind === 'TEACHER_CLASH').length, 0);
    });

    it('flags a class planned for more lessons than the week holds', () => {
        const requirements = [req('8A', 'Maths', 't1', 30), req('8A', 'English', 't2', 15)];
        const result = generateTimetables({ config, classIds: ['8A'], requirements, existing: {}, seed: 9, attempts: 3 });
        assert.ok(result.unplaced[0].reason.includes('45 lessons'));
        assert.ok(findIssues(config, result.grids, requirements).some((i) => i.kind === 'OVER_CAPACITY'));
    });

    it('fills a realistic school: 6 full classes sharing teachers', () => {
        const subjects: [string, number][] = [['Maths', 6], ['English', 5], ['Afrikaans', 4], ['Science', 5], ['Social', 4], ['Technology', 4], ['EMS', 4], ['LO', 4], ['Arts', 4]];
        const classes = ['8A', '8B', '8C', '9A', '9B', '9C'];
        const requirements: Requirement[] = [];
        classes.forEach((c, ci) => {
            subjects.forEach(([s, n], si) => {
                // Each teacher takes one subject for three classes: 3 x <=6 lessons, well under 40.
                requirements.push(req(c, s, `${s}-teacher-${ci < 3 ? 'a' : 'b'}${si % 2}`, n));
            });
        });
        const result = generateTimetables({ config, classIds: classes, requirements, existing: {}, seed: 11 });
        assert.equal(result.unplaced.length, 0, JSON.stringify(result.unplaced));
        assert.equal(findIssues(config, result.grids, requirements).length, 0);
    });

    it('gives the same timetable for the same seed', () => {
        const requirements = [req('8A', 'Maths', 'peter', 5), req('8A', 'English', 'linda', 5)];
        const a = generateTimetables({ config, classIds: ['8A'], requirements, existing: {}, seed: 42 });
        const b = generateTimetables({ config, classIds: ['8A'], requirements, existing: {}, seed: 42 });
        assert.deepEqual(a.grids, b.grids);
    });
});

describe('Timetable storage and bell schedule', () => {
    it('round-trips a grid through the stored format', () => {
        const grid = emptyGrid(config);
        grid.Wednesday[4] = { subjectId: 's1', subjectName: 'Maths', teacherProfileId: 't1', teacherName: 'Peter', locked: true };
        const stored = toStored(config, grid);
        assert.equal((stored.Wednesday as { time: string }[])[0].time, '11:05 - 11:50');
        assert.deepEqual(fromStored(config, stored), grid);
    });

    it('rejects overlapping or malformed periods', () => {
        assert.ok(parseTimetableConfig({ days: ['Monday'], periods: [{ start: '08:00', end: '07:00', kind: 'LESSON' }] }).error);
        assert.ok(parseTimetableConfig({
            days: ['Monday'],
            periods: [
                { start: '08:00', end: '09:00', kind: 'LESSON' },
                { start: '08:30', end: '09:30', kind: 'LESSON' },
            ],
        }).error);
        assert.ok(parseTimetableConfig({ days: [], periods: [] }).error);
        assert.equal(parseTimetableConfig(DEFAULT_TIMETABLE_CONFIG).config?.periods.length, 10);
    });
});

describe('Suggested lessons per week', () => {
    it('fills the week and favours Maths and languages', async () => {
        const { suggestPeriodsPerWeek } = await import('../../lib/timetable/suggest');
        const names = ['Mathematics', 'English', 'Natural Sciences', 'Life Orientation'];
        const out = suggestPeriodsPerWeek(names, 40);
        assert.equal(out.reduce((a, b) => a + b, 0), 40);
        assert.ok(out[0] > out[2] && out[2] > out[3]);
        assert.deepEqual(suggestPeriodsPerWeek(['A', 'B', 'C'], 2).reduce((a, b) => a + b, 0), 2);
        assert.deepEqual(suggestPeriodsPerWeek([], 40), []);
    });
});

describe('Keeping saved timetables current', () => {
    it('follows teacher changes and drops subjects a class no longer takes', async () => {
        const { refreshTeachers } = await import('../../lib/timetable/school');
        const grid = emptyGrid(config);
        grid.Monday[0] = { subjectId: 'maths', subjectName: 'Maths', teacherProfileId: 'old', teacherName: 'Old Teacher' };
        grid.Monday[1] = { subjectId: 'gone', subjectName: 'Dropped', teacherProfileId: 'x', teacherName: 'X' };
        const grids = { c1: grid };
        refreshTeachers(grids, [{ ...req('c1', 'Maths', 'new', 5), subjectId: 'maths', teacherName: 'New Teacher' }]);
        assert.equal(grids.c1.Monday[0]?.teacherProfileId, 'new');
        assert.equal(grids.c1.Monday[0]?.teacherName, 'New Teacher');
        assert.equal(grids.c1.Monday[1], null);
    });
});
