import { prisma } from './prisma';
import { createNotifications, type CreateNotificationInput } from './notifications';

/**
 * Tells learners and their parents (in-app) that a mark is available.
 * Only for released assessments. Pass learnerIds to notify just those learners
 * (e.g. newly marked); otherwise everyone with a mark is told.
 */
export async function notifyMarksAvailable(assessmentId: string, learnerIds?: string[]): Promise<number> {
    if (learnerIds && learnerIds.length === 0) return 0;
    const assessment = await prisma.assessment.findUnique({
        where: { id: assessmentId },
        select: {
            title: true,
            totalMarks: true,
            released: true,
            subject: { select: { name: true } },
            grades: {
                where: learnerIds ? { learnerId: { in: learnerIds } } : {},
                select: {
                    score: true,
                    learner: {
                        select: {
                            userId: true,
                            parentIds: true,
                            user: { select: { firstName: true, isActive: true } },
                        },
                    },
                },
            },
        },
    });
    if (!assessment || !assessment.released) return 0;

    const out: CreateNotificationInput[] = [];
    for (const g of assessment.grades) {
        if (!g.learner.user.isActive) continue;
        const pct = assessment.totalMarks > 0 ? Math.round((g.score / assessment.totalMarks) * 100) : null;
        const markText = `${g.score}/${assessment.totalMarks}${pct != null ? ` (${pct}%)` : ''}`;
        const title = `New mark: ${assessment.subject.name}`;
        out.push({
            userId: g.learner.userId,
            title,
            message: `You got ${markText} for ${assessment.title}.`,
            type: 'ACADEMIC',
            link: '/dashboard/learner',
        });
        for (const parentId of g.learner.parentIds) {
            out.push({
                userId: parentId,
                title,
                message: `${g.learner.user.firstName} got ${markText} for ${assessment.title}.`,
                type: 'ACADEMIC',
                link: '/dashboard/parent',
            });
        }
    }
    await createNotifications(out);
    return out.length;
}
