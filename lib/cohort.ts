/**
 * Which learners belonged to a class (or took a subject) in a given school year.
 *
 * After year end, learners sit in next year's classes, but the closed year's
 * marks, comments and schedules must still list the learners who were in the
 * class that year. LearnerClassHistory records that. Rules:
 * - learners recorded in the class for that year are included;
 * - learners currently in the class who have no record for that year (not
 *   moved yet) are included for the current year, or when nobody in the
 *   school has a record for that year (year end was never run).
 */

import { prisma } from './prisma';
import type { AuthContext } from './api-auth';
import { canManageSchool } from './permissions';
import { getLearnersForSubject, getStaffContext } from './staff-context';

export type CohortLearner = {
    id: string;
    classId: string | null;
    className: string | null;
    user: { firstName: string; lastName: string; idNumber: string | null };
};

const userSelect = { firstName: true, lastName: true, idNumber: true } as const;

async function yearHasRecords(schoolId: string, year: number): Promise<boolean> {
    return (await prisma.learnerClassHistory.count({ where: { schoolId, year } })) > 0;
}

function includeCurrent(year: number, anyRecords: boolean): boolean {
    return year >= new Date().getFullYear() || !anyRecords;
}

/** Learners of one class in a year. */
export async function classLearnersForYear(schoolId: string, classId: string, year: number): Promise<CohortLearner[]> {
    const [history, current, anyRecords] = await Promise.all([
        prisma.learnerClassHistory.findMany({
            where: { schoolId, classId, year },
            select: { learnerId: true, className: true },
        }),
        prisma.learnerProfile.findMany({
            where: { classId, class: { schoolId } },
            select: { id: true, classId: true, class: { select: { name: true } }, user: { select: userSelect } },
        }),
        yearHasRecords(schoolId, year),
    ]);

    const recorded = history.length
        ? await prisma.learnerProfile.findMany({
              where: { id: { in: history.map((h) => h.learnerId) }, user: { schoolId } },
              select: { id: true, user: { select: userSelect } },
          })
        : [];
    const nameFor = new Map(history.map((h) => [h.learnerId, h.className]));
    const out: CohortLearner[] = recorded.map((l) => ({
        id: l.id,
        classId,
        className: nameFor.get(l.id) ?? null,
        user: l.user,
    }));

    if (includeCurrent(year, anyRecords)) {
        const moved = new Set(
            (
                await prisma.learnerClassHistory.findMany({
                    where: { schoolId, year, learnerId: { in: current.map((c) => c.id) } },
                    select: { learnerId: true },
                })
            ).map((h) => h.learnerId)
        );
        const have = new Set(out.map((o) => o.id));
        for (const c of current) {
            if (moved.has(c.id) || have.has(c.id)) continue;
            out.push({ id: c.id, classId: c.classId, className: c.class?.name ?? null, user: c.user });
        }
    }

    return out.sort((a, b) => a.user.lastName.localeCompare(b.user.lastName) || a.user.firstName.localeCompare(b.user.firstName));
}

/**
 * Learners who took a subject in a year, limited (for a subject teacher) to
 * the classes they teach it to.
 */
export async function subjectLearnersForYear(auth: AuthContext, subjectId: string, year: number): Promise<CohortLearner[]> {
    const schoolId = auth.schoolId as string;
    const subject = await prisma.subject.findFirst({
        where: { id: subjectId, schoolId },
        select: { id: true, grade: true, teacherId: true, offering: true, classSubjects: { select: { classId: true, teacherProfileId: true } } },
    });
    if (!subject) return [];

    const manager = canManageSchool(auth.role) || auth.role === 'HOD';
    const ctx = await getStaffContext(auth);

    // Classes whose learners count for this teacher and subject.
    let classIds: string[];
    if (subject.classSubjects.length > 0) {
        classIds = subject.classSubjects
            .filter((cs) => manager || cs.teacherProfileId === ctx.teacherProfileId)
            .map((cs) => cs.classId);
    } else if (subject.offering !== 'OPTIONAL' && (manager || subject.teacherId === ctx.teacherProfileId)) {
        classIds = (await prisma.class.findMany({ where: { schoolId, grade: subject.grade }, select: { id: true } })).map((c) => c.id);
    } else {
        classIds = [];
    }

    const anyRecords = await yearHasRecords(schoolId, year);
    const out = new Map<string, CohortLearner>();

    if (classIds.length) {
        const history = await prisma.learnerClassHistory.findMany({
            where: { schoolId, year, classId: { in: classIds } },
            select: { learnerId: true, classId: true, className: true },
        });
        if (history.length) {
            const learners = await prisma.learnerProfile.findMany({
                where: { id: { in: history.map((h) => h.learnerId) }, user: { schoolId } },
                select: { id: true, user: { select: userSelect } },
            });
            const h = new Map(history.map((x) => [x.learnerId, x]));
            for (const l of learners) {
                out.set(l.id, { id: l.id, classId: h.get(l.id)?.classId ?? null, className: h.get(l.id)?.className ?? null, user: l.user });
            }
        }
    }

    if (includeCurrent(year, anyRecords)) {
        const current = await getLearnersForSubject(auth, subjectId);
        const moved = new Set(
            (
                await prisma.learnerClassHistory.findMany({
                    where: { schoolId, year, learnerId: { in: current.map((c) => c.id) } },
                    select: { learnerId: true },
                })
            ).map((x) => x.learnerId)
        );
        for (const c of current) {
            if (moved.has(c.id) || out.has(c.id)) continue;
            out.set(c.id, {
                id: c.id,
                classId: c.classId,
                className: (c as { class?: { name: string } | null }).class?.name ?? null,
                user: { firstName: c.user.firstName, lastName: c.user.lastName, idNumber: c.user.idNumber ?? null },
            });
        }
    }

    return [...out.values()].sort(
        (a, b) => a.user.lastName.localeCompare(b.user.lastName) || a.user.firstName.localeCompare(b.user.firstName)
    );
}
