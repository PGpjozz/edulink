import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { copyKey, copyPrefix, daysLate, listItems, nextCopyNumbers, reminderDue, repeatedCopies, tidyCopy } from '../../lib/asset-loan-rules';

const due = new Date('2027-03-10'); // as the date picker sends it
const at = (s: string) => new Date(`${s}+02:00`);

describe('late books', () => {
    it('is not late on the return date itself, in South African time', () => {
        assert.equal(daysLate(due, at('2027-03-10T09:00:00')), 0);
        assert.equal(daysLate(due, at('2027-03-10T23:59:00')), 0);
        assert.equal(daysLate(due, at('2027-03-11T00:30:00')), 1);
        assert.equal(daysLate(null), 0);
        assert.equal(daysLate('nonsense'), 0);
    });
    it('reminds the day after, then weekly, then stops', () => {
        const loan = (remindedAt: string | null) => ({ dueAt: due, remindedAt: remindedAt ? at(remindedAt) : null });
        assert.equal(reminderDue(loan(null), at('2027-03-10T07:00:00')), false);
        assert.equal(reminderDue(loan(null), at('2027-03-11T07:00:00')), true);
        assert.equal(reminderDue(loan('2027-03-11T07:20:00'), at('2027-03-17T07:00:00')), false);
        assert.equal(reminderDue(loan('2027-03-11T07:20:00'), at('2027-03-18T07:00:00')), true);
        assert.equal(reminderDue(loan(null), at('2027-05-20T07:00:00')), false);
        assert.equal(reminderDue({ dueAt: null, remindedAt: null }), false);
    });
});

describe('book numbers', () => {
    it('treats capitals and spaces as the same copy', () => {
        assert.equal(tidyCopy('  A  12 '), 'A 12');
        assert.equal(tidyCopy(undefined), '');
        assert.equal(copyKey('A 12'), copyKey('a12'));
        assert.deepEqual(repeatedCopies(new Map([['x', 'A12'], ['y', 'b1'], ['z', 'a 12']])), ['x', 'z']);
    });
    it('never makes up a number that is already used', () => {
        assert.equal(copyPrefix('Platinum Maths 9'), 'PLATIN');
        assert.equal(copyPrefix('***'), 'ITEM');
        assert.deepEqual(nextCopyNumbers('PLATIN', 1, 3, ['platin-002', '']), ['PLATIN-003', 'PLATIN-004', 'PLATIN-005']);
        assert.deepEqual(nextCopyNumbers('X', 0, 0, []), []);
    });
    it('names items with their copy', () => {
        assert.equal(listItems([{ name: 'Maths', identifier: '12' }, { name: 'Atlas', identifier: null }]), 'Maths (copy 12), Atlas');
    });
});
