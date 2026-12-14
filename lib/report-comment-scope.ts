import { prisma } from './prisma';
import type { AuthContext } from './api-auth';
import { canManageSchool } from './permissions';
import { canAccessSubject, getLearnersForSubject, getStaffContext } from './staff-context';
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
 * Returns null when not allowed.
 */
export async function resolveCommentScope(
    auth: AuthContext,
    params: { subjectId?: string | null; classId?: string | null }
): Promise<CommentScope | null> {
    const schoolId = auth.schoolId as string;

    if (params.subjectId) {
        const subject = await prisma.subject.findFirst({
            where: { id: params.subjectId, schoolId },
            select: { id: true, name: true, grade: true },
        });
        if (!subject || !(await canAccessSubject(auth, subject.id))) return null;
        const learners = await getLearnersForSubject(auth, subject.id);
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
                className: (l as { class?: { name: string } | null }).class?.name ?? null,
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
                learners: {
                    select: { id: true, user: { select: { firstName: true, lastName: true } } },
                    orderBy: { user: { lastName: 'asc' } },
                },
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
            learners: klass.learners.map((l) => ({
                id: l.id,
                firstName: l.user.firstName,
                lastName: l.user.lastName,
                className: klass.name,
            })),
        };
    }

    return null;
}
