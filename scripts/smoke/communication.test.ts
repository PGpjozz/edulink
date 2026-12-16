import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canMessage } from '../../lib/messaging';
import { canTarget, describeTarget, parseTarget, targetFromAnnouncement, targetIncludes } from '../../lib/audience-rules';
import { checkQuizInput, lockedQuizChange } from '../../lib/quiz-input';
import { rescheduleBookings, slotStarts } from '../../lib/ptm';

describe('Staff messaging', () => {
    it('lets staff message each other', () => {
        assert.equal(canMessage('TEACHER', 'HOD'), true);
        assert.equal(canMessage('HOD', 'PRINCIPAL'), true);
        assert.equal(canMessage('SCHOOL_OWNER', 'TEACHER'), true);
    });
    it('keeps parents and learners talking only to staff', () => {
        assert.equal(canMessage('PARENT', 'PARENT'), false);
        assert.equal(canMessage('PARENT', 'LEARNER'), false);
        assert.equal(canMessage('LEARNER', 'PARENT'), false);
    });
});

describe('Audience targets', () => {
    it('reads "parents of grade 11"', () => {
        const t = parseTarget({ group: 'PARENTS', scope: 'GRADE', grades: ['11'] });
        assert.ok(t.ok);
        if (t.ok) assert.equal(describeTarget(t.target), 'Parents · Grade 11');
    });
    it('reads "8B parents only" with class names', () => {
        const t = parseTarget({ group: 'PARENTS', scope: 'CLASS', classIds: ['c8b'] });
        assert.ok(t.ok);
        if (t.ok) assert.equal(describeTarget(t.target, { c8b: '8B' }), 'Parents · 8B');
    });
    it('needs a grade or class for those scopes, and keeps all staff school-wide', () => {
        assert.equal(parseTarget({ group: 'PARENTS', scope: 'GRADE', grades: [] }).ok, false);
        assert.equal(parseTarget({ group: 'STAFF', scope: 'CLASS', classIds: ['x'] }).ok, false);
    });
    it('shows parents only what is for them', () => {
        const parentsOf11 = { group: 'PARENTS' as const, scope: 'GRADE' as const, grades: ['11'], classIds: [] };
        assert.equal(targetIncludes(parentsOf11, { kind: 'PARENT', grades: ['11'], classIds: [] }), true);
        assert.equal(targetIncludes(parentsOf11, { kind: 'PARENT', grades: ['8'], classIds: [] }), false);
        assert.equal(targetIncludes(parentsOf11, { kind: 'LEARNER', grades: ['11'], classIds: [] }), false);
        const learners = { group: 'LEARNERS' as const, scope: 'SCHOOL' as const, grades: [], classIds: [] };
        assert.equal(targetIncludes(learners, { kind: 'PARENT', grades: ['8'], classIds: [] }), false);
        const staff = { group: 'STAFF' as const, scope: 'SCHOOL' as const, grades: [], classIds: [] };
        assert.equal(targetIncludes(staff, { kind: 'PARENT', grades: [], classIds: [] }), false);
        assert.equal(targetIncludes(staff, { kind: 'STAFF', grades: [], classIds: [] }), true);
    });
    it('reads older announcements', () => {
        assert.deepEqual(targetFromAnnouncement({ audience: 'PARENTS' }).group, 'PARENTS');
        assert.deepEqual(targetFromAnnouncement({ audience: 'GRADE', grade: '9' }).grades, ['9']);
    });
    it('limits teachers to the classes and grades they teach', () => {
        const ctx = { classIds: ['a'], gradesTaught: ['9'] };
        assert.equal(canTarget('TEACHER', ctx, { group: 'PARENTS', scope: 'CLASS', grades: [], classIds: ['a'] }), null);
        assert.notEqual(canTarget('TEACHER', ctx, { group: 'PARENTS', scope: 'CLASS', grades: [], classIds: ['b'] }), null);
        assert.notEqual(canTarget('TEACHER', ctx, { group: 'ALL', scope: 'SCHOOL', grades: [], classIds: [] }), null);
        assert.notEqual(canTarget('TEACHER', ctx, { group: 'STAFF', scope: 'SCHOOL', grades: [], classIds: [] }), null);
        assert.equal(canTarget('PRINCIPAL', ctx, { group: 'ALL', scope: 'SCHOOL', grades: [], classIds: [] }), null);
    });
});

describe('Quiz editing', () => {
    const quiz = {
        title: 'Fractions',
        subjectId: 's1',
        timeLimit: 20,
        questions: [{ id: 'q1', text: 'Half of 10?', points: 1, options: [{ id: 'o1', text: '5', isCorrect: true }, { id: 'o2', text: '2', isCorrect: false }] }],
    };
    it('accepts a valid quiz and rejects one with no correct answer', () => {
        assert.equal(checkQuizInput(quiz).ok, true);
        const bad = structuredClone(quiz);
        bad.questions[0].options[0].isCorrect = false;
        assert.equal(checkQuizInput(bad).ok, false);
    });
    const stored = [{ id: 'q1', points: 1, options: [{ id: 'o1', isCorrect: true }, { id: 'o2', isCorrect: false }] }];
    it('allows wording changes after learners wrote it', () => {
        const c = checkQuizInput({ ...quiz, questions: [{ ...quiz.questions[0], text: 'What is half of 10?' }] });
        assert.ok(c.ok);
        if (c.ok) assert.equal(lockedQuizChange(stored, c.quiz.questions), null);
    });
    it('blocks changing the answer or adding questions after learners wrote it', () => {
        const flipped = structuredClone(quiz);
        flipped.questions[0].options[0].isCorrect = false;
        flipped.questions[0].options[1].isCorrect = true;
        const c = checkQuizInput(flipped);
        assert.ok(c.ok);
        if (c.ok) assert.notEqual(lockedQuizChange(stored, c.quiz.questions), null);
        const more = checkQuizInput({ ...quiz, questions: [...quiz.questions, { text: 'New', points: 1, options: [{ text: 'a', isCorrect: true }, { text: 'b', isCorrect: false }] }] });
        assert.ok(more.ok);
        if (more.ok) assert.notEqual(lockedQuizChange(stored, more.quiz.questions), null);
    });
});

describe('Meeting reschedule', () => {
    const at = (h: number, m = 0) => new Date(Date.UTC(2026, 7, 13, h, m));
    it('lists slots', () => {
        assert.equal(slotStarts({ start: at(14), end: at(15), slotMinutes: 10 }).length, 6);
    });
    it('keeps each booking in its place when the session moves', () => {
        const plan = rescheduleBookings({ start: at(14), slotMinutes: 10 }, { start: at(16), end: at(17), slotMinutes: 10 }, [{ id: 'b', start: at(14, 20) }]);
        assert.equal(plan.moved[0].start.toISOString(), at(16, 20).toISOString());
        assert.equal(plan.cancelled.length, 0);
    });
    it('cancels bookings that no longer fit', () => {
        const plan = rescheduleBookings({ start: at(14), slotMinutes: 10 }, { start: at(14), end: at(14, 20), slotMinutes: 10 }, [
            { id: 'a', start: at(14) },
            { id: 'b', start: at(14, 50) },
        ]);
        assert.deepEqual(plan.moved.map((m) => m.id), ['a']);
        assert.deepEqual(plan.cancelled, ['b']);
    });
});
