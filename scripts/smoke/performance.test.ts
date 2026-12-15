import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diff, learnerSubjectAverages, levelOf, passRate, summarise } from '../../lib/performance-math';

test('learner averages are weighted per subject, like report cards', () => {
    const out = learnerSubjectAverages([
        { subjectId: 'maths', weight: 10, totalMarks: 50, grades: [{ learnerId: 'a', score: 25 }, { learnerId: 'b', score: 50 }] },
        { subjectId: 'maths', weight: 30, totalMarks: 100, grades: [{ learnerId: 'a', score: 90 }] },
        { subjectId: 'english', weight: 0, totalMarks: 0, grades: [{ learnerId: 'a', score: 5 }] }, // no total: ignored
    ]);
    const a = out.find((x) => x.learnerId === 'a' && x.subjectId === 'maths')!;
    assert.equal(a.avg, (50 * 10 + 90 * 30) / 40); // 80
    assert.equal(out.find((x) => x.learnerId === 'b')!.avg, 100);
    assert.equal(out.some((x) => x.subjectId === 'english'), false);
});

test('pass rate, support count and change', () => {
    const s = summarise([30, 45, 50, 80]);
    assert.equal(s.withMarks, 4);
    assert.equal(s.average, 51.3);
    assert.equal(s.passRate, 50);
    assert.equal(s.below40, 1);
    assert.equal(passRate([]), null);
    assert.equal(diff(55.25, 50), 5.3);
    assert.equal(diff(null, 50), null);
    assert.equal(levelOf(49.9), 3);
    assert.equal(levelOf(80), 7);
});
