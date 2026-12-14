import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    assessmentTerm,
    checkAssessmentInput,
    checkScore,
    inTerm,
    parseTermQuery,
    roundOrNull,
    termDateRange,
    toPercent,
    weightedAverage,
} from '../../lib/grading';

describe('toPercent', () => {
    it('works out a percentage', () => {
        assert.equal(toPercent(40, 50), 80);
    });
    it('keeps a score of 0 as 0%, not missing', () => {
        assert.equal(toPercent(0, 50), 0);
    });
    it('refuses a total of 0 instead of returning Infinity', () => {
        assert.equal(toPercent(10, 0), null);
        assert.equal(toPercent(null, 50), null);
    });
});

describe('weightedAverage', () => {
    it('weights an exam more than a quiz', () => {
        // Quiz 100% weight 10, exam 40% weight 30 -> (1000 + 1200) / 40 = 55
        const avg = weightedAverage([
            { percent: 100, weight: 10 },
            { percent: 40, weight: 30 },
        ]);
        assert.equal(avg, 55);
    });
    it('skips assessments that are not marked', () => {
        const avg = weightedAverage([
            { percent: 80, weight: 20 },
            { percent: null, weight: 80 },
        ]);
        assert.equal(avg, 80);
    });
    it('falls back to a plain average when all weights are 0', () => {
        assert.equal(weightedAverage([{ percent: 50, weight: 0 }, { percent: 70, weight: 0 }]), 60);
    });
    it('returns null with no marks, and 0 for a real 0', () => {
        assert.equal(weightedAverage([]), null);
        assert.equal(roundOrNull(weightedAverage([{ percent: 0, weight: 10 }])), 0);
    });
});

describe('checkScore', () => {
    it('accepts 0 and the full total', () => {
        assert.deepEqual(checkScore(0, 50), { ok: true, score: 0 });
        assert.deepEqual(checkScore('50', 50), { ok: true, score: 50 });
        assert.deepEqual(checkScore(12.5, 50), { ok: true, score: 12.5 });
    });
    it('rejects more than the total, negatives, empty and text', () => {
        assert.equal(checkScore(51, 50).ok, false);
        assert.equal(checkScore(-1, 50).ok, false);
        assert.equal(checkScore('', 50).ok, false);
        assert.equal(checkScore(undefined, 50).ok, false);
        assert.equal(checkScore('abc', 50).ok, false);
    });
});

describe('terms', () => {
    it('works out the term from the date when none is stored', () => {
        assert.deepEqual(assessmentTerm({ date: new Date(2026, 4, 10) }), { term: 2, year: 2026 });
        assert.deepEqual(assessmentTerm({ date: new Date(2026, 4, 10), term: 3, year: 2026 }), { term: 3, year: 2026 });
    });
    it('filters by term and by year', () => {
        const a = { date: new Date(2026, 1, 1), term: 1, year: 2026 };
        assert.equal(inTerm(a, 1, 2026), true);
        assert.equal(inTerm(a, 2, 2026), false);
        assert.equal(inTerm(a, null, 2026), true);
        assert.equal(inTerm(a, 1, 2025), false);
    });
    it('reads ?term= and ?year= from a URL', () => {
        const now = new Date(2026, 7, 1); // Term 3
        assert.equal(parseTermQuery(new URLSearchParams(''), now).term, 3);
        assert.equal(parseTermQuery(new URLSearchParams('term=2'), now).term, 2);
        assert.equal(parseTermQuery(new URLSearchParams('term=year'), now).term, null);
        assert.equal(parseTermQuery(new URLSearchParams('term=9'), now).term, 3);
        assert.equal(parseTermQuery(new URLSearchParams('term=1&year=2025'), now).year, 2025);
    });
    it('gives term date ranges', () => {
        const r = termDateRange(2, 2026);
        assert.equal(r.from.getMonth(), 3);
        assert.equal(r.to.getMonth(), 6);
    });
});

describe('checkAssessmentInput', () => {
    const base = { title: 'Test 1', type: 'TEST', totalMarks: 50, weight: 20, date: '2026-05-10' };
    it('accepts a valid assessment and fills term and year from the date', () => {
        const r = checkAssessmentInput(base);
        assert.equal(r.ok, true);
        if (r.ok) {
            assert.equal(r.data.term, 2);
            assert.equal(r.data.year, 2026);
            assert.equal(r.data.released, true);
        }
    });
    it('rejects total marks of 0, bad weight and unknown types', () => {
        assert.equal(checkAssessmentInput({ ...base, totalMarks: 0 }).ok, false);
        assert.equal(checkAssessmentInput({ ...base, totalMarks: 12.5 }).ok, false);
        assert.equal(checkAssessmentInput({ ...base, weight: 150 }).ok, false);
        assert.equal(checkAssessmentInput({ ...base, type: 'NONSENSE' }).ok, false);
        assert.equal(checkAssessmentInput({ ...base, term: 5 }).ok, false);
    });
    it('only checks fields that are sent when editing', () => {
        const r = checkAssessmentInput({ released: false }, true);
        assert.equal(r.ok, true);
        if (r.ok) assert.deepEqual(r.data, { released: false });
    });
});
