import { prisma } from './prisma';
import type { AuthContext } from './api-auth';
import { canManageSchool } from './permissions';
import { canAccessSubject, getStaffContext } from './staff-context';
import { classLearnersForYear, subjectLearnersForYear } from './cohort';
import { subjectIdsForLearnerClass } from './learner-subjects';
import { GENERAL_KEY } from './report-comments';

export type CommentScope = {
    kind: 'subject' | 'class';
    subjectKey: string; // subject id or GENERAL
    title: string;
    subjectName: string | null;
    subjectIds: string[]; // subjects whose marks count
    learners: { id: string; firstName: string; lastName: string; className: string | null }[];
};

/**
 * Who a teacher writes report comments for: the learners of a subject they
 * teach, or (class teachers and management) the learners of a class.
 * The learner list is the one for the given year (after year end, the
 * recorded class lists). Returns null when not allowed.
 */
export async function resolveCommentScope(
    auth: AuthContext,
    params: { subjectId?: string | null; classId?: string | null; year: number }
): Promise<CommentScope | null> {
    const schoolId = auth.schoolId as string;

    if (params.subjectId) {
        const subject = await prisma.subject.findFirst({
            where: { id: params.subjectId, schoolId },
            select: { id: true, name: true, grade: true },
        });
        if (!subject || !(await canAccessSubject(auth, subject.id))) return null;
        const learners = await subjectLearnersForYear(auth, subject.id, params.year);
        return {
            kind: 'subject',
            subjectKey: subject.id,
            title: `${subject.name} (Grade ${subject.grade})`,
            subjectName: subject.name,
            subjectIds: [subject.id],
            learners: learners.map((l) => ({
                id: l.id,
                firstName: l.user.firstName,
                lastName: l.user.lastName,
                className: l.className,
            })),
        };
    }

    if (params.classId) {
        const klass = await prisma.class.findFirst({
            where: { id: params.classId, schoolId },
            select: {
                id: true,
                name: true,
                grade: true,
                teacherProfileId: true,
            },
        });
        if (!klass) return null;
        if (!canManageSchool(auth.role)) {
            const ctx = await getStaffContext(auth);
            if (!ctx.teacherProfileId || ctx.teacherProfileId !== klass.teacherProfileId) return null;
        }
        return {
            kind: 'class',
            subjectKey: GENERAL_KEY,
            title: `Class ${klass.name} — class teacher's comment`,
            subjectName: null,
            subjectIds: await subjectIdsForLearnerClass(schoolId, { id: klass.id, grade: klass.grade }),
            learners: (await classLearnersForYear(schoolId, klass.id, params.year)).map((l) => ({
                id: l.id,
                firstName: l.user.firstName,
                lastName: l.user.lastName,
                className: klass.name,
            })),
        };
    }

    return null;
}
