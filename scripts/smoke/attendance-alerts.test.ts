import { it } from 'node:test';
import assert from 'node:assert/strict';
import { newlyAbsentOrLate } from '../../lib/attendance-alerts';

it('alerts once: only learners whose mark changed to absent or late', () => {
    const now = [
        { learnerId: 'a', status: 'ABSENT' }, { learnerId: 'b', status: 'ABSENT' },
        { learnerId: 'c', status: 'LATE' }, { learnerId: 'd', status: 'PRESENT' },
    ];
    assert.deepEqual(newlyAbsentOrLate(now, []).map((r) => r.learnerId), ['a', 'b', 'c']);
    assert.deepEqual(newlyAbsentOrLate(now, now), []);
    const before = [{ learnerId: 'a', status: 'ABSENT' }, { learnerId: 'b', status: 'PRESENT' }, { learnerId: 'c', status: 'ABSENT' }];
    assert.deepEqual(newlyAbsentOrLate(now, before).map((r) => r.learnerId), ['b', 'c']);
});
