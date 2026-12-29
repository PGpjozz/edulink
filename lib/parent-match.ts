import { phoneLogin } from './sign-in-id';

/** Works out which account a parent on a form or spreadsheet is: an existing one, a new one, or a clash. */

export type ParentDetails = { firstName: string; lastName: string; email: string; phone: string };
export type ParentCandidate = {
    id: string;
    role: string;
    schoolId: string | null;
    firstName: string;
    lastName: string;
    email: string | null;
    idNumber: string | null;
    phoneNumber: string | null;
};
export type ParentMatch =
    | { kind: 'existing'; user: ParentCandidate; otherSchool: boolean }
    /** idNumber is the cellphone number they sign in with, only when they have no email. */
    | { kind: 'new'; email: string | null; idNumber: string | null; phoneNumber: string | null }
    | { kind: 'clash'; error: string };

const plainName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim().toLowerCase().replace(/\s+/g, ' ');

export function matchParent(p: ParentDetails, candidates: ParentCandidate[], schoolId: string): ParentMatch {
    const email = p.email.trim().toLowerCase();
    const login = phoneLogin(p.phone);
    const existing = (user: ParentCandidate): ParentMatch => ({ kind: 'existing', user, otherSchool: user.schoolId !== schoolId });

    if (email) {
        const same = candidates.find((c) => c.email?.toLowerCase() === email);
        if (same) return same.role === 'PARENT' ? existing(same) : { kind: 'clash', error: 'That parent email already belongs to another account' };
    }
    // Phones are shared and change hands, so a phone number only counts together with the same name.
    if (login) {
        const holder = candidates.find((c) => c.idNumber === login);
        if (holder?.role === 'PARENT' && plainName(holder) === plainName(p)) return existing(holder);
        if (!email) {
            const sameParent = candidates.find(
                (c) => c.role === 'PARENT' && c.schoolId === schoolId && phoneLogin(c.phoneNumber) === login && plainName(c) === plainName(p),
            );
            if (sameParent) return existing(sameParent);
            if (holder) {
                return {
                    kind: 'clash',
                    error: 'Another parent already signs in with this cellphone number. Use the same name if it is the same parent, or add an email or another number.',
                };
            }
        }
    }
    if (!email && !login) return { kind: 'clash', error: 'Enter an email or a full cellphone number for the parent' };
    return { kind: 'new', email: email || null, idNumber: email ? null : login, phoneNumber: p.phone.trim() || null };
}
