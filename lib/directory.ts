import { prisma } from '@/lib/prisma';
import type { AuthContext } from '@/lib/api-auth';
import { canManageSchool, isStaffRole } from '@/lib/permissions';
import { getStaffContext } from '@/lib/staff-context';

export type DirectoryEntry = {
    id: string;
    firstName: string;
    lastName: string;
    role: string;
    /** Why this person is listed, e.g. "Parent of Lindiwe Dube (11B)" or "Teacher · Mathematics". */
    label: string;
    group: 'Staff' | 'Parents' | 'Learners';
};

const ROLE_WORD: Record<string, string> = {
    SCHOOL_OWNER: 'School owner',
    PRINCIPAL: 'Principal',
    SCHOOL_ADMIN: 'School admin',
    HOD: 'Head of department',
    TEACHER: 'Teacher',
};

const STAFF = ['SCHOOL_OWNER', 'PRINCIPAL', 'SCHOOL_ADMIN', 'HOD', 'TEACHER'] as const;
const LEADERS = ['PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'] as const;

/** All staff of the school, labelled with their role and department or subjects. */
async function staffEntries(schoolId: string, onlyIds?: Set<string>, extra: Map<string, string[]> = new Map()) {
    const staff = await prisma.user.findMany({
        where: { schoolId, isActive: true, deletedAt: null, role: { in: [...STAFF] } },
        select: {
            id: true,
            firstName: true,
            lastName: true,
            role: true,
            departmentsLed: { select: { name: true } },
            teacherProfile: { select: { department: { select: { name: true } } } },
        },
        orderBy: [{ lastName: 'asc' }],
    });
    return staff
        .filter((s) => !onlyIds || onlyIds.has(s.id))
        .map<DirectoryEntry>((s) => {
            const bits = [
                s.departmentsLed.length ? `HOD · ${s.departmentsLed.map((d) => d.name).join(', ')}` : ROLE_WORD[s.role] ?? s.role,
                ...(extra.get(s.id) ?? []),
            ];
            if (!s.departmentsLed.length && s.teacherProfile?.department && !extra.get(s.id)?.length) bits.push(s.teacherProfile.department.name);
            return { id: s.id, firstName: s.firstName, lastName: s.lastName, role: s.role, label: [...new Set(bits)].join(' · '), group: 'Staff' };
        });
}

/** Learners (by profile id) and their parents, labelled with class and child names. */
async function learnerAndParentEntries(where: { schoolId: string; learnerIds?: string[] }) {
    const learners = await prisma.learnerProfile.findMany({
        where: {
            user: { schoolId: where.schoolId, isActive: true, deletedAt: null },
            ...(where.learnerIds ? { id: { in: where.learnerIds } } : {}),
        },
        select: {
            userId: true,
            parentIds: true,
            class: { select: { name: true } },
            user: { select: { firstName: true, lastName: true } },
        },
    });
    const parentIds = [...new Set(learners.flatMap((l) => l.parentIds))];
    const parents = parentIds.length
        ? await prisma.user.findMany({
              where: { id: { in: parentIds }, role: 'PARENT', isActive: true, deletedAt: null },
              select: { id: true, firstName: true, lastName: true },
          })
        : [];
    const childrenOf = new Map<string, string[]>();
    for (const l of learners) {
        for (const p of l.parentIds) {
            const list = childrenOf.get(p) ?? [];
            list.push(`${l.user.firstName} ${l.user.lastName}${l.class ? ` (${l.class.name})` : ''}`);
            childrenOf.set(p, list);
        }
    }
    const learnerEntries = learners.map<DirectoryEntry>((l) => ({
        id: l.userId,
        firstName: l.user.firstName,
        lastName: l.user.lastName,
        role: 'LEARNER',
        label: `Learner${l.class ? ` · ${l.class.name}` : ''}`,
        group: 'Learners',
    }));
    const parentEntries = parents.map<DirectoryEntry>((p) => ({
        id: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        role: 'PARENT',
        label: `Parent of ${(childrenOf.get(p.id) ?? []).join(', ')}`,
        group: 'Parents',
    }));
    return { learnerEntries, parentEntries };
}

/** Staff who teach these classes, with the subjects they teach there; class teachers; their HODs. */
async function staffForClasses(schoolId: string, classIds: string[]) {
    const extra = new Map<string, string[]>();
    const add = (id: string | null | undefined, text: string) => {
        if (!id) return;
        const list = extra.get(id) ?? [];
        if (!list.includes(text)) list.push(text);
        extra.set(id, list);
    };
    if (!classIds.length) return extra;
    const [classSubjects, classes] = await Promise.all([
        prisma.classSubject.findMany({
            where: { classId: { in: classIds }, class: { schoolId } },
            select: {
                subject: { select: { name: true, department: { select: { hodUserId: true, name: true } } } },
                teacher: { select: { userId: true } },
            },
        }),
        prisma.class.findMany({
            where: { id: { in: classIds }, schoolId },
            select: { name: true, teacher: { select: { userId: true } } },
        }),
    ]);
    for (const cs of classSubjects) {
        add(cs.teacher?.userId, cs.subject.name);
        add(cs.subject.department?.hodUserId, `${cs.subject.name} department`);
    }
    for (const c of classes) add(c.teacher?.userId, `Class teacher ${c.name}`);
    return extra;
}

/**
 * Who this user may message one to one.
 * School leaders: everyone at the school. HODs and teachers: all staff, and the learners they teach and their parents.
 * Parents: their children's teachers, class teachers, HODs and the school's leaders. Learners: the same for themselves.
 */
export async function messagingDirectory(auth: AuthContext): Promise<DirectoryEntry[]> {
    const schoolId = auth.schoolId;
    if (!schoolId) return [];

    if (canManageSchool(auth.role)) {
        const [staff, people] = await Promise.all([staffEntries(schoolId), learnerAndParentEntries({ schoolId })]);
        return [...staff, ...people.parentEntries, ...people.learnerEntries].filter((e) => e.id !== auth.userId);
    }

    if (isStaffRole(auth.role)) {
        const ctx = await getStaffContext(auth);
        const [staff, people] = await Promise.all([
            staffEntries(schoolId),
            learnerAndParentEntries({ schoolId, learnerIds: ctx.learnerIds }),
        ]);
        return [...staff, ...people.parentEntries, ...people.learnerEntries].filter((e) => e.id !== auth.userId);
    }

    if (auth.role === 'PARENT' || auth.role === 'LEARNER') {
        let classIds: string[] = [];
        if (auth.role === 'PARENT') {
            const parent = await prisma.parentProfile.findUnique({ where: { userId: auth.userId }, select: { learnerIds: true } });
            const kids = await prisma.learnerProfile.findMany({
                where: { id: { in: parent?.learnerIds ?? [] }, user: { schoolId } },
                select: { classId: true },
            });
            classIds = kids.map((k) => k.classId).filter((c): c is string => !!c);
        } else {
            const me = await prisma.learnerProfile.findUnique({ where: { userId: auth.userId }, select: { classId: true } });
            classIds = me?.classId ? [me.classId] : [];
        }
        const extra = await staffForClasses(schoolId, classIds);
        const leaders = await prisma.user.findMany({
            where: { schoolId, isActive: true, role: { in: [...LEADERS] } },
            select: { id: true },
        });
        const allowed = new Set([...extra.keys(), ...leaders.map((l) => l.id)]);
        return staffEntries(schoolId, allowed, extra);
    }

    return [];
}

/** Whether two people have written to each other at this school before (so an old thread stays readable). */
export async function haveTalked(schoolId: string, a: string, b: string) {
    const n = await prisma.message.count({
        where: { schoolId, OR: [{ senderId: a, recipientId: b }, { senderId: b, recipientId: a }] },
    });
    return n > 0;
}
