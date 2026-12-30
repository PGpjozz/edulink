import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isLearnerNumber, officialId, parseLearnerId, phoneLogin, randomLearnerNumber, signInCandidates } from '../../lib/sign-in-id';
import { matchParent, type ParentCandidate } from '../../lib/parent-match';
import { applicationGrades, ALL_GRADES } from '../../lib/grades-offered';
import { checkRateLimit, clearRateLimit, refundRateLimit } from '../../lib/rate-limit';

describe('learner IDs', () => {
    const id = (raw: string) => { const r = parseLearnerId(raw); return r.ok ? r.id : false; };
    it('accepts SA IDs, passports and no ID', () => {
        assert.equal(id('080101 5001 085'), '0801015001085');
        assert.equal(id(' a0 1234567 '), 'A01234567');
        assert.equal(id('63-123456 a 42'), '63123456A42');
        assert.equal(id('512345678'), '512345678');
        assert.equal(id(''), null);
    });
    it('still catches typing mistakes', () => {
        for (const bad of ['0801015001086', '080101500108', 'O801015001085', '9.3E+12', '(13-digit SA ID)', 'passport', '0821234567', 'BC-1234567', '12345']) {
            assert.equal(id(bad), false, bad);
        }
    });
    it('makes learner numbers that never pass as an official ID', () => {
        const n = randomLearnerNumber();
        assert.ok(isLearnerNumber(n));
        assert.equal(officialId(n), '');
        assert.equal(officialId('0801015001085'), '0801015001085');
    });
});

describe('signing in without an email', () => {
    it('reads one cellphone number however it is typed', () => {
        for (const p of ['0821234567', '082 123 4567', '+27 82 123 4567', '+27 (0)82 123 4567', '0027821234567', '27821234567', '821234567']) {
            assert.equal(phoneLogin(p), '0821234567', p);
        }
        assert.equal(phoneLogin('+263 77 123 4567'), '+263771234567');
        for (const p of ['', '082123', 'none', '0801015001085']) assert.equal(phoneLogin(p), null, p);
    });
    it('tries the exact name first and finds learner numbers typed loosely', () => {
        assert.equal(signInCandidates('0801015001085')[0], '0801015001085');
        assert.ok(signInCandidates('bc 1234567').includes('BC-1234567'));
        assert.ok(signInCandidates('+27821234567').includes('0821234567'));
        assert.ok(signInCandidates('a01234567').includes('A01234567'));
    });
});

describe('matching a parent', () => {
    const mum: ParentCandidate = { id: 'mum', role: 'PARENT', schoolId: 's1', firstName: 'Rudo', lastName: 'Moyo', email: null, idNumber: '0731234567', phoneNumber: '073 123 4567' };
    const details = { firstName: 'Rudo', lastName: 'Moyo', email: '', phone: '+27731234567' };
    it('links brothers and sisters to the same parent by cellphone and name', () => {
        const m = matchParent({ ...details, firstName: ' rudo' }, [mum], 's1');
        assert.ok(m.kind === 'existing' && m.user.id === 'mum' && !m.otherSchool);
    });
    it('finds a parent who has an email when only their cellphone is given', () => {
        const m = matchParent(details, [{ ...mum, email: 'rudo@example.com', idNumber: null }], 's1');
        assert.equal(m.kind, 'existing');
    });
    it('never links another person who has the same number', () => {
        assert.equal(matchParent({ ...details, firstName: 'Tendai' }, [mum], 's1').kind, 'clash');
    });
    it('makes a new account that signs in by email, or else by cellphone', () => {
        assert.deepEqual(matchParent(details, [], 's1'), { kind: 'new', email: null, idNumber: '0731234567', phoneNumber: '+27731234567' });
        assert.deepEqual(matchParent({ ...details, email: 'R@Example.com' }, [], 's1'), { kind: 'new', email: 'r@example.com', idNumber: null, phoneNumber: '+27731234567' });
    });
    it('does not turn a staff account into a parent', () => {
        const teacher = { ...mum, role: 'TEACHER', email: 't@example.com', idNumber: null };
        assert.equal(matchParent({ ...details, email: 't@example.com' }, [teacher], 's1').kind, 'clash');
    });
});

describe('grades on the application form', () => {
    it('uses the school’s choice, then its classes, then every grade', () => {
        assert.deepEqual(applicationGrades(['9', '8'], ['1']), ['8', '9']);
        assert.deepEqual(applicationGrades([], ['3', 'R', '3']), ['R', '3']);
        assert.deepEqual(applicationGrades([], []), ALL_GRADES);
    });
});

describe('sign-in limit', () => {
    it('does not count correct passwords', () => {
        for (let i = 0; i < 50; i++) {
            assert.equal(checkRateLimit('t:ip', 3, 60_000).allowed, true);
            refundRateLimit('t:ip');
        }
        for (let i = 0; i < 3; i++) checkRateLimit('t:ip', 3, 60_000);
        assert.equal(checkRateLimit('t:ip', 3, 60_000).allowed, false);
        clearRateLimit('t:ip');
        assert.equal(checkRateLimit('t:ip', 3, 60_000).allowed, true);
    });
});
