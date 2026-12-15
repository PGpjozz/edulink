import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capsLevelFor, combineReport, type ReportColumn, type ReportPeriodData } from '../../lib/report-combine';

function period(term: number | null, subjects: [string, number | null, string | null][], avg: number | null, general: string | null = null): ReportPeriodData {
    return {
        learner: { name: 'Test Learner', grade: '10', className: '10A', schoolName: 'School', schoolLogoUrl: null },
        classTeacher: null,
        principal: null,
        generalComment: general,
        term: term == null ? 'Full year 2026' : `Term ${term}, 2026`,
        period: { term, year: 2026 },
        subjects: subjects.map(([name, average, comment]) => ({
            subjectId: name, subjectName: name, subjectCode: '', average, level: null, assessmentsCounted: 1, comment, descriptor: null,
        })),
        stats: { attendanceRate: 90, overallAverage: avg },
    };
}
const col = (key: string, data: ReportPeriodData): ReportColumn => ({ key, label: data.term, data });

test('CAPS levels follow the published bands', () => {
    assert.equal(capsLevelFor(null), null);
    assert.equal(capsLevelFor(80), 7);
    assert.equal(capsLevelFor(79.9), 6);
    assert.equal(capsLevelFor(50), 4);
    assert.equal(capsLevelFor(29), 1);
});

test('terms line up per subject, with change and the latest term comments', () => {
    const r = combineReport([
        col('1', period(1, [['Maths', 40, 'T1 maths'], ['English', 70, null]], 55, 'T1 general')),
        col('2', period(2, [['Maths', 55, 'T2 maths'], ['Life Sciences', 30, null]], 50, 'T2 general')),
        col('year', period(null, [['Maths', 48, 'T2 maths'], ['English', 70, null], ['Life Sciences', 30, null]], 52, 'T2 general')),
    ]);
    assert.deepEqual(r.rows.map((x) => x.name), ['Maths', 'English', 'Life Sciences']);
    const maths = r.rows[0];
    assert.deepEqual(maths.marks, [40, 55, 48]);
    assert.equal(maths.change, 15); // Term 1 to Term 2; the year column is not a term
    assert.equal(maths.latest, 48);
    assert.equal(maths.level, 3);
    assert.equal(maths.comment, 'T2 maths');
    assert.deepEqual(r.rows[1].marks, [70, null, 70]);
    assert.equal(r.rows[1].change, null);
    assert.equal(r.generalComment, 'T2 general');
    assert.equal(r.showChange, true);
    assert.equal(r.best?.name, 'English');
    assert.deepEqual(r.below50.map((x) => x.name), ['Maths', 'Life Sciences']);
    assert.equal(r.latestAverage, 52);
});

test('one term shows no change column', () => {
    const r = combineReport([col('3', period(3, [['Maths', 65, null]], 65))]);
    assert.equal(r.showChange, false);
    assert.equal(r.rows[0].change, null);
});
