import { prisma } from './prisma';
import type { AuthContext } from './api-auth';
import { canManageSchool } from './permissions';
import { getStaffContext } from './staff-context';
import type { Prisma } from '@prisma/client';

/** A class and subject that one teacher teaches together. */
export type TeachingPair = {
    classId: string;
    className: string;
    grade: string;
    subjectId: string;
    subjectName: string;
};

export const pairKey = (classId: string, subjectId: string) => `${classId}:${subjectId}`;

/**
 * The classes and subjects this user teaches. A class subject row names its
 * teacher; a row with no teacher falls back to the subject's teacher; a
 * compulsory subject with no rows at all counts for every class in its grade.
 */
export async function teachingPairs(auth: AuthContext): Promise<TeachingPair[]> {
    const schoolId = auth.schoolId;
    if (!schoolId) return [];
    const profile = await prisma.teacherProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } });
    if (!profile) return [];

    const [rows, ownSubjectsWithoutRows] = await Promise.all([
        prisma.classSubject.findMany({
            where: {
                class: { schoolId },
                OR: [
                    { teacherProfileId: profile.id },
                    { teacherProfileId: null, subject: { teacherId: profile.id } },
                ],
            },
            select: {
                class: { select: { id: true, name: true, grade: true } },
                subject: { select: { id: true, name: true } },
            },
        }),
        prisma.subject.findMany({
            where: { schoolId, teacherId: profile.id, offering: 'COMPULSORY', classSubjects: { none: {} } },
            select: { id: true, name: true, grade: true },
        }),
    ]);

    const out = new Map<string, TeachingPair>();
    for (const r of rows) {
        out.set(pairKey(r.class.id, r.subject.id), {
            classId: r.class.id,
            className: r.class.name,
            grade: r.class.grade,
            subjectId: r.subject.id,
            subjectName: r.subject.name,
        });
    }

    if (ownSubjectsWithoutRows.length) {
        const classes = await prisma.class.findMany({
            where: { schoolId, grade: { in: [...new Set(ownSubjectsWithoutRows.map((s) => s.grade))] } },
            select: { id: true, name: true, grade: true },
        });
        for (const s of ownSubjectsWithoutRows) {
            for (const c of classes.filter((k) => k.grade === s.grade)) {
                out.set(pairKey(c.id, s.id), { classId: c.id, className: c.name, grade: c.grade, subjectId: s.id, subjectName: s.name });
            }
        }
    }

    return [...out.values()].sort(
        (a, b) => a.subjectName.localeCompare(b.subjectName) || a.className.localeCompare(b.className, undefined, { numeric: true })
    );
}

/** Which homework a staff member can see: managers see all, HODs their departments, teachers their own and their classes. */
export async function staffHomeworkWhere(auth: AuthContext, pairs?: TeachingPair[]): Promise<Prisma.HomeworkWhereInput> {
    const schoolId = auth.schoolId as string;
    if (canManageSchool(auth.role)) return { schoolId };

    const mine = pairs ?? (await teachingPairs(auth));
    const or: Prisma.HomeworkWhereInput[] = [{ teacherId: auth.userId }];
    for (const p of mine) or.push({ classId: p.classId, subjectId: p.subjectId });

    if (auth.role === 'HOD') {
        const ctx = await getStaffContext(auth);
        if (ctx.departmentIdsLed.length) or.push({ subject: { departmentId: { in: ctx.departmentIdsLed } } });
    }
    return { schoolId, OR: or };
}

/** Whether a staff member can open a homework's submissions and mark them. */
export async function canViewHomework(auth: AuthContext, homeworkId: string) {
    const where = await staffHomeworkWhere(auth);
    return prisma.homework.findFirst({ where: { AND: [where, { id: homeworkId }] } });
}

/** Only the teacher who set a homework, or a school manager, may change or delete it. */
export function canEditHomework(auth: AuthContext, homework: { teacherId: string }) {
    return homework.teacherId === auth.userId || canManageSchool(auth.role);
}
