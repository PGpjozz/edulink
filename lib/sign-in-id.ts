/**
 * What people without an email address sign in with. It is kept in User.idNumber, which is unique:
 * - learners: SA ID number, another official number (passport, foreign ID), or a learner number we make (BC-1234567)
 * - parents without email: their cellphone number (0821234567, or +263771234567 for other countries)
 * Safe to use in the browser (no database access here).
 */
import { normalizeSaId, validateSaId } from './sa-id';
import { normalizePhone } from './whatsapp/rules';

const LEARNER_NUMBER_RE = /^BC-\d{7}$/;

/** True for a learner number made by BrightCampus, which is not an official ID. */
export const isLearnerNumber = (id: string | null | undefined) => LEARNER_NUMBER_RE.test(id ?? '');

/** The ID for official lists such as mark schedules: empty when the learner only has a learner number. */
export const officialId = (id: string | null | undefined) => (isLearnerNumber(id) ? '' : id ?? '');

/** A learner number for someone without an ID, e.g. "BC-4827193". The caller checks it is not taken. */
export function randomLearnerNumber(): string {
    const [n] = crypto.getRandomValues(new Uint32Array(1));
    return `BC-${String(n % 10_000_000).padStart(7, '0')}`;
}

/** The cellphone number a parent signs in with, or null when it is not a full phone number. */
export function phoneLogin(raw: string | null | undefined): string | null {
    let s = String(raw ?? '').replace(/[^\d+]/g, '');
    // Excel drops the first 0 of a number that is not stored as text.
    if (/^[1-8]\d{8}$/.test(s)) s = `0${s}`;
    const digits = normalizePhone(s)?.replace(/^270/, '27');
    if (!digits) return null;
    if (/^27[1-8]\d{8}$/.test(digits)) return `0${digits.slice(2)}`;
    return /^(\+|00)/.test(s) && !digits.startsWith('27') ? `+${digits}` : null;
}

export type LearnerId = { ok: true; id: string | null } | { ok: false; error: string };

/** Checks a learner's ID. Empty is fine (id null: give them a learner number). Likely typing mistakes are refused. */
export function parseLearnerId(raw: string | null | undefined): LearnerId {
    const typed = String(raw ?? '').trim();
    if (!typed) return { ok: true, id: null };
    if (/^\d(\.\d+)?e\+?\d+$/i.test(typed) || /^\d+\.\d+$/.test(typed)) {
        return { ok: false, error: 'Excel changed this ID number (e.g. 9.3E+12). Format the ID column as Text, retype the IDs and save again.' };
    }
    if (isLearnerNumber(typed.toUpperCase())) return { ok: false, error: 'Learner numbers are made by BrightCampus. Leave the ID empty to get one.' };
    const id = typed.replace(/[\s\-/.]/g, '').toUpperCase();
    if (!/^[A-Z0-9]+$/.test(id) || !/\d/.test(id)) {
        return { ok: false, error: 'Enter an SA ID or passport number, or leave the ID empty if there is none' };
    }
    const digits = normalizeSaId(id);
    if (digits.length === id.length) {
        if (id.length === 13) {
            const check = validateSaId(id);
            return check.valid ? { ok: true, id } : { ok: false, error: `${check.error}. Leave the ID empty if you don't know it.` };
        }
        if (id.length > 10) return { ok: false, error: 'SA ID number must be exactly 13 digits' };
        if (phoneLogin(id)?.length === id.length) return { ok: false, error: 'This looks like a phone number, not an ID number' };
    } else if (id.length === 13 && digits.length >= 11) {
        return { ok: false, error: 'This looks like an SA ID number with a letter in it' };
    }
    if (id.length < 6 || id.length > 20) return { ok: false, error: 'An ID or passport number has 6 to 20 letters and digits' };
    return { ok: true, id };
}

/** Everything a typed sign-in name (not an email) may be stored as, most exact first. */
export function signInCandidates(typed: string): string[] {
    const t = typed.trim();
    const plain = t.replace(/[\s\-/.]/g, '').toUpperCase();
    const learnerNumber = /^BC\d{7}$/.test(plain) ? `BC-${plain.slice(2)}` : null;
    return [...new Set([t, learnerNumber, plain, phoneLogin(t)].filter((v): v is string => !!v))];
}
