/**
 * Importing learners (with parents) and staff from a spreadsheet.
 * checkRows: validates every row and says what will happen, without saving.
 * importRows: does the same checks, then creates the accounts.
 */

import bcrypt from 'bcryptjs';
import { prisma } from './prisma';
import { findParent, newLearnerNumber, parentCandidates } from './accounts';
import { matchParent } from './parent-match';
import { isLearnerNumber, parseLearnerId, phoneLogin } from './sign-in-id';
import { linkParentToLearners } from './parent-links';
import { checkLearnerCapacity } from './school-subscription';
import { generateFriendlyPassword } from './friendly-password';

export const LEARNER_COLUMNS = [
    'first_name',
    'last_name',
    'id_number',
    'grade',
    'class',
    'parent_first_name',
    'parent_last_name',
    'parent_email',
    'parent_phone',
] as const;
export const STAFF_COLUMNS = ['first_name', 'last_name', 'email', 'role', 'phone'] as const;
export const STAFF_ROLES = ['TEACHER', 'HOD', 'SCHOOL_ADMIN'] as const;
export const MAX_ROWS_PER_REQUEST = 50;

export type ImportKind = 'learners' | 'staff';
export type RowResult = {
    row: number; // spreadsheet row number (header is row 1)
    ok: boolean;
    errors: string[];
    notes: string[]; // e.g. "Parent will be linked (already at the school)"
};
export type CreatedAccount = {
    row: number;
    role: string;
    name: string;
    signIn: string; // email, ID number, learner number or cellphone number
    password: string | null; // null when the account already existed
    note?: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
/** Like s, with "none", "n/a" or "-" counted as empty. */
const opt = (v: unknown) => (/^(n\/?a|none|nil|no|unknown|-+)$/i.test(s(v)) ? '' : s(v));
const nameKey = (classId: string, first: string, last: string) => `${classId}|${first} ${last}`.toLowerCase().replace(/\s+/g, ' ');

function normaliseRole(raw: string): string {
    const r = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (r === 'ADMIN') return 'SCHOOL_ADMIN';
    if (r === 'HEAD_OF_DEPARTMENT') return 'HOD';
    return r;
}

type Prepared =
    | {
          kind: 'learners';
          rows: {
              row: number;
              firstName: string;
              lastName: string;
              idNumber: string | null; // null: give them a learner number
              grade: string;
              classId: string | null;
              className: string;
              parent: { firstName: string; lastName: string; email: string; phone: string } | null;
          }[];
      }
    | {
          kind: 'staff';
          rows: { row: number; firstName: string; lastName: string; email: string; role: string; phone: string }[];
      };

async function prepare(
    schoolId: string,
    kind: ImportKind,
    rows: Record<string, unknown>[],
    firstRowNumber: number
): Promise<{ results: RowResult[]; prepared: Prepared }> {
    const results: RowResult[] = rows.map((_, i) => ({ row: firstRowNumber + i, ok: true, errors: [], notes: [] }));
    const fail = (i: number, msg: string) => {
        results[i].ok = false;
        results[i].errors.push(msg);
    };

    if (kind === 'staff') {
        const data = rows.map((r, i) => ({
            row: firstRowNumber + i,
            firstName: s(r.first_name),
            lastName: s(r.last_name),
            email: s(r.email).toLowerCase(),
            role: normaliseRole(s(r.role) || 'TEACHER'),
            phone: s(r.phone),
        }));
        const seen = new Map<string, number>();
        data.forEach((d, i) => {
            if (!d.firstName) fail(i, 'First name is missing');
            if (!d.lastName) fail(i, 'Last name is missing');
            if (!EMAIL_RE.test(d.email)) fail(i, 'Email is missing or not valid');
            if (!(STAFF_ROLES as readonly string[]).includes(d.role)) fail(i, 'Role must be TEACHER, HOD or SCHOOL_ADMIN');
            if (d.email && seen.has(d.email)) fail(i, `Same email as row ${seen.get(d.email)}`);
            else if (d.email) seen.set(d.email, d.row);
        });
        const emails = data.map((d) => d.email).filter(Boolean);
        const taken = await prisma.user.findMany({
            where: { email: { in: emails, mode: 'insensitive' } },
            select: { email: true },
        });
        const takenSet = new Set(taken.map((t) => (t.email ?? '').toLowerCase()));
        data.forEach((d, i) => {
            if (takenSet.has(d.email)) fail(i, 'An account with this email already exists');
        });
        return { results, prepared: { kind: 'staff', rows: data } };
    }

    // Learners
    const classes = await prisma.class.findMany({ where: { schoolId }, select: { id: true, name: true, grade: true } });
    const classKey = (grade: string, name: string) => `${grade.trim().toLowerCase()}|${name.trim().toLowerCase().replace(/\s+/g, '')}`;
    const byKey = new Map(classes.map((c) => [classKey(c.grade, c.name), c]));
    const byName = new Map<string, typeof classes>();
    classes.forEach((c) => {
        const k = c.name.trim().toLowerCase().replace(/\s+/g, '');
        byName.set(k, [...(byName.get(k) ?? []), c]);
    });

    const data = rows.map((r, i) => {
        const pFirst = s(r.parent_first_name);
        const pLast = s(r.parent_last_name);
        const pEmail = opt(r.parent_email).toLowerCase();
        const pPhone = opt(r.parent_phone);
        const anyParent = !!(pFirst || pLast || pEmail || pPhone);
        return {
            row: firstRowNumber + i,
            firstName: s(r.first_name),
            lastName: s(r.last_name),
            idNumber: null as string | null,
            grade: s(r.grade).replace(/^grade\s*/i, ''),
            className: s(r.class),
            classId: null as string | null,
            parent: anyParent ? { firstName: pFirst, lastName: pLast, email: pEmail, phone: pPhone } : null,
        };
    });

    const seenIds = new Map<string, number>();
    data.forEach((d, i) => {
        if (!d.firstName) fail(i, 'First name is missing');
        if (!d.lastName) fail(i, 'Last name is missing');
        const id = parseLearnerId(opt(rows[i].id_number));
        if (!id.ok) fail(i, id.error);
        else if (id.id) d.idNumber = id.id;
        else results[i].notes.push('No ID: gets a learner number to sign in with');
        if (d.idNumber && seenIds.has(d.idNumber)) fail(i, `Same ID number as row ${seenIds.get(d.idNumber)}`);
        else if (d.idNumber) seenIds.set(d.idNumber, d.row);

        // Class: "8A" with grade 8, or just "8A" when the name is unique.
        let klass = d.grade && d.className ? byKey.get(classKey(d.grade, d.className)) : undefined;
        if (!klass && d.className) {
            const matches = byName.get(d.className.toLowerCase().replace(/\s+/g, '')) ?? [];
            if (matches.length === 1 && (!d.grade || matches[0].grade === d.grade)) klass = matches[0];
        }
        if (!d.className) fail(i, 'Class is missing');
        else if (!klass) fail(i, `Class "${d.className}"${d.grade ? ` in grade ${d.grade}` : ''} was not found. Create it first.`);
        else {
            d.classId = klass.id;
            d.grade = klass.grade;
        }

        // A parent we can't make an account for never holds the learner back; a mistake in the details does.
        if (d.parent) {
            const p = d.parent;
            if (!p.firstName && !p.lastName && !p.email) {
                results[i].notes.push('Parent not added: the name is missing');
                d.parent = null;
            } else if (!p.firstName || !p.lastName) fail(i, "Parent's first and last name are both needed");
            else if (!p.email && !p.phone) {
                results[i].notes.push('Parent not added: no email or cellphone number');
                d.parent = null;
            } else if (p.email && !EMAIL_RE.test(p.email)) fail(i, 'Parent email is not valid');
            else if (!p.email && !phoneLogin(p.phone)) fail(i, 'Parent cellphone number is not complete');
        }
    });

    const ids = data.map((d) => d.idNumber).filter((v): v is string => !!v);
    const existingIds = await prisma.user.findMany({ where: { idNumber: { in: ids } }, select: { idNumber: true } });
    const existingIdSet = new Set(existingIds.map((u) => u.idNumber));
    data.forEach((d, i) => {
        if (d.idNumber && existingIdSet.has(d.idNumber)) fail(i, 'A learner with this ID number already has an account');
    });

    // Without an ID, the name and class are all there is to stop the same child being added twice.
    const classIds = [...new Set(data.map((d) => d.classId).filter((v): v is string => !!v))];
    const classmates = classIds.length
        ? await prisma.learnerProfile.findMany({
              where: { classId: { in: classIds }, user: { isActive: true } },
              select: { classId: true, user: { select: { firstName: true, lastName: true, idNumber: true } } },
          })
        : [];
    const inClass = new Map<string, boolean>(); // true: at least one of them has no ID
    for (const c of classmates) {
        const k = nameKey(c.classId!, c.user.firstName, c.user.lastName);
        inClass.set(k, !!inClass.get(k) || isLearnerNumber(c.user.idNumber));
    }
    const noIdInFile = new Map<string, number>();
    data.forEach((d, i) => {
        if (!results[i].ok || !d.classId) return;
        const k = nameKey(d.classId, d.firstName, d.lastName);
        if (d.idNumber) {
            if (inClass.get(k)) fail(i, 'This learner is already in the class without an ID. Add the ID with Edit under People & accounts');
            return;
        }
        if (inClass.has(k)) fail(i, 'A learner with this name is already in this class. If this is someone else, use Add learner in the class');
        else if (noIdInFile.has(k)) fail(i, `Same learner as row ${noIdInFile.get(k)}`);
        else noIdInFile.set(k, d.row);
    });

    const candidates = await parentCandidates(schoolId, data.flatMap((d) => (d.parent ? [d.parent] : [])));
    const rowOfNewParent = new Map<string, number>();
    data.forEach((d, i) => {
        if (!d.parent || !results[i].ok) return;
        const m = matchParent(d.parent, candidates, schoolId);
        if (m.kind === 'clash') fail(i, m.error);
        else if (m.kind === 'existing') {
            const row = rowOfNewParent.get(m.user.id);
            if (row) results[i].notes.push(`Same parent as row ${row}: will be linked`);
            else if (m.otherSchool) fail(i, 'This parent has an account at another school. Add this learner by hand, with Add learner in the class, to link them');
            else results[i].notes.push(`Parent already has an account (${m.user.firstName} ${m.user.lastName}): will be linked`);
        } else {
            results[i].notes.push(m.email ? 'New parent account' : 'New parent account: signs in with their cellphone number');
            const id = `row:${d.row}`;
            rowOfNewParent.set(id, d.row);
            candidates.push({ id, role: 'PARENT', schoolId, firstName: d.parent.firstName, lastName: d.parent.lastName, email: m.email, idNumber: m.idNumber, phoneNumber: m.phoneNumber });
        }
    });

    return { results, prepared: { kind: 'learners', rows: data } };
}

export async function checkRows(schoolId: string, kind: ImportKind, rows: Record<string, unknown>[], firstRowNumber = 2) {
    const { results } = await prepare(schoolId, kind, rows, firstRowNumber);
    let capacity: { allowed: boolean; message?: string; remaining?: number | null } | null = null;
    if (kind === 'learners') {
        const cap = await checkLearnerCapacity(schoolId);
        const remaining = Number.isFinite(cap.learnerLimit) ? Math.max(0, cap.learnerLimit - cap.learnerCount) : null;
        const okRows = results.filter((r) => r.ok).length;
        capacity = {
            allowed: remaining == null || okRows <= remaining,
            remaining,
            message:
                remaining != null && okRows > remaining
                    ? `Your plan has room for ${remaining} more learner(s). Upgrade the plan or import fewer.`
                    : undefined,
        };
    }
    return { results, capacity };
}

/**
 * Creates the accounts for rows that pass every check. Rows with problems are
 * skipped and reported. Passwords are generated and returned once.
 */
export async function importRows(opts: {
    schoolId: string;
    actorUserId: string;
    kind: ImportKind;
    rows: Record<string, unknown>[];
    firstRowNumber: number;
}): Promise<{ results: RowResult[]; created: CreatedAccount[] }> {
    const { results, prepared } = await prepare(opts.schoolId, opts.kind, opts.rows, opts.firstRowNumber);
    const created: CreatedAccount[] = [];

    if (prepared.kind === 'staff') {
        for (let i = 0; i < prepared.rows.length; i++) {
            if (!results[i].ok) continue;
            const d = prepared.rows[i];
            const password = generateFriendlyPassword();
            try {
                await prisma.user.create({
                    data: {
                        firstName: d.firstName,
                        lastName: d.lastName,
                        email: d.email,
                        phoneNumber: d.phone || null,
                        password: await bcrypt.hash(password, 10),
                        role: d.role as 'TEACHER' | 'HOD' | 'SCHOOL_ADMIN',
                        schoolId: opts.schoolId,
                        isActive: true,
                        mustChangePassword: true,
                        ...(d.role === 'TEACHER' || d.role === 'HOD' ? { teacherProfile: { create: {} } } : {}),
                    },
                });
                created.push({ row: d.row, role: d.role, name: `${d.firstName} ${d.lastName}`, signIn: d.email, password });
            } catch (err) {
                console.error('Import staff row failed', err);
                results[i].ok = false;
                results[i].errors.push('Could not create this account');
            }
        }
        return { results, created };
    }

    // Learners: capacity first.
    const cap = await checkLearnerCapacity(opts.schoolId);
    let room = Number.isFinite(cap.learnerLimit) ? Math.max(0, cap.learnerLimit - cap.learnerCount) : Infinity;

    for (let i = 0; i < prepared.rows.length; i++) {
        if (!results[i].ok) continue;
        const d = prepared.rows[i];
        if (room <= 0) {
            results[i].ok = false;
            results[i].errors.push('Your plan has no room for more learners');
            continue;
        }
        const password = generateFriendlyPassword();
        try {
            const idNumber = d.idNumber ?? (await newLearnerNumber());
            const learner = await prisma.user.create({
                data: {
                    firstName: d.firstName,
                    lastName: d.lastName,
                    idNumber,
                    password: await bcrypt.hash(password, 10),
                    role: 'LEARNER',
                    schoolId: opts.schoolId,
                    isActive: true,
                    mustChangePassword: true,
                    learnerProfile: { create: { grade: d.grade, classId: d.classId } },
                },
                select: { learnerProfile: { select: { id: true } } },
            });
            room--;
            created.push({ row: d.row, role: 'LEARNER', name: `${d.firstName} ${d.lastName}`, signIn: idNumber, password, ...(d.idNumber ? {} : { note: 'Learner number, because no ID was given' }) });

            if (d.parent && learner.learnerProfile) {
                // Looked up again here: an earlier row may just have created this parent.
                const m = await findParent(opts.schoolId, d.parent);
                const name = `${d.parent.firstName} ${d.parent.lastName}`;
                let parentId: string;
                if (m.kind === 'clash') throw new Error(m.error);
                if (m.kind === 'new') {
                    const parentPassword = generateFriendlyPassword();
                    const parent = await prisma.user.create({
                        data: {
                            firstName: d.parent.firstName,
                            lastName: d.parent.lastName,
                            email: m.email,
                            idNumber: m.idNumber,
                            phoneNumber: m.phoneNumber,
                            password: await bcrypt.hash(parentPassword, 10),
                            role: 'PARENT',
                            schoolId: opts.schoolId,
                            isActive: true,
                            mustChangePassword: true,
                            parentProfile: { create: { learnerIds: [] } },
                        },
                        select: { id: true },
                    });
                    parentId = parent.id;
                    created.push({ row: d.row, role: 'PARENT', name, signIn: (m.email ?? m.idNumber)!, password: parentPassword, note: `Parent of ${d.firstName} ${d.lastName}` });
                } else {
                    parentId = m.user.id;
                    created.push({
                        row: d.row,
                        role: 'PARENT',
                        name,
                        signIn: m.user.email ?? m.user.idNumber ?? '',
                        password: null,
                        note: `Existing account, now linked to ${d.firstName} ${d.lastName}`,
                    });
                }
                await linkParentToLearners(opts.schoolId, parentId, [learner.learnerProfile.id], 'add');
            }
        } catch (err) {
            console.error('Import learner row failed', err);
            results[i].ok = false;
            results[i].errors.push('Could not create this account');
        }
    }
    return { results, created };
}
