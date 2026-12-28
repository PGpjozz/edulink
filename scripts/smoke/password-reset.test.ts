import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canResetPasswordOf } from '../../lib/permissions';
import { generateFriendlyPassword } from '../../lib/friendly-password';
import { validatePassword } from '../../lib/password';

describe('who may reset a password', () => {
    it('lets school admins reset learners, parents, teachers and other admins', () => {
        for (const target of ['LEARNER', 'PARENT', 'TEACHER', 'HOD', 'SCHOOL_ADMIN']) {
            assert.equal(canResetPasswordOf('SCHOOL_ADMIN', target), true, target);
        }
    });
    it('never lets anyone reset a more senior role', () => {
        assert.equal(canResetPasswordOf('SCHOOL_ADMIN', 'PRINCIPAL'), false);
        assert.equal(canResetPasswordOf('SCHOOL_ADMIN', 'SCHOOL_OWNER'), false);
        assert.equal(canResetPasswordOf('PRINCIPAL', 'SCHOOL_OWNER'), false);
        assert.equal(canResetPasswordOf('TEACHER', 'SCHOOL_ADMIN'), false);
    });
    it('lets the principal reset everyone below the owner, and the owner everyone', () => {
        assert.equal(canResetPasswordOf('PRINCIPAL', 'SCHOOL_ADMIN'), true);
        assert.equal(canResetPasswordOf('SCHOOL_OWNER', 'PRINCIPAL'), true);
    });
    it('keeps provider accounts, unknown roles and non-staff out', () => {
        assert.equal(canResetPasswordOf('SCHOOL_OWNER', 'PROVIDER'), false);
        assert.equal(canResetPasswordOf('PRINCIPAL', 'SOMETHING'), false);
        assert.equal(canResetPasswordOf('PARENT', 'LEARNER'), false);
        assert.equal(canResetPasswordOf('LEARNER', 'LEARNER'), false);
    });
});

describe('temporary password', () => {
    it('passes the password rules', () => {
        const pw = generateFriendlyPassword();
        assert.match(pw, /^[a-z]{4}-[a-z]{4}-\d{4}$/);
        assert.equal(validatePassword(pw), null);
    });
});
