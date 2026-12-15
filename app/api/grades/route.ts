import { NextResponse } from 'next/server';
import { closedYearMessage } from '@/lib/closed-year';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canAccessSubject } from '@/lib/staff-context';
import type { AuthContext } from '@/lib/api-auth';
import { subjectLearnersForYear } from '@/lib/cohort';
import { loadTermCalendar } from '@/lib/terms-server';
import { canManageSchool } from '@/lib/permissions';
import { assessmentTerm, checkScore } from '@/lib/grading';
import { notifyMarksAvailable } from '@/lib/marks-notify';

type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

type IncomingGrade = { learnerId?: unknown; score?: unknown; comments?: unknown };

/** Learners who took the assessment's subject in the assessment's year. */
async function learnersForAssessment(
    auth: AuthContext,
    a: { subjectId: string; date: Date; term: number | null; year: number | null }
): Promise<string[]> {
    const calendar = await loadTermCalendar(auth.schoolId as string);
    const { year } = assessmentTerm(a, calendar);
    return (await subjectLearnersForYear(auth, a.subjectId, year)).map((l) => l.id);
}

export async function GET(req: Request) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER', 'LEARNER', 'PARENT'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const assessmentId = searchParams.get('assessmentId');

    if (!assessmentId) {
        return new NextResponse('Assessment ID required', { status: 400 });
    }

    try {
        const assessment = await prisma.assessment.findFirst({
            where: { id: assessmentId, subject: { schoolId: auth.schoolId as string } },
            select: { id: true, subjectId: true, released: true, date: true, term: true, year: true }
        });

        if (!assessment) {
            return new NextResponse('Assessment not found', { status: 404 });
        }

        const isStaff = ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'].includes(auth.role);
        if (isStaff && !canManageSchool(auth.role) && !(await canAccessSubject(auth, assessment.subjectId))) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        // Learners and parents only see marks once the teacher releases them.
        if (!isStaff && !assessment.released) return NextResponse.json([]);

        let learnerFilter: string[] | null = null;
        if (auth.role === 'LEARNER') {
            const learnerProfile = await prisma.learnerProfile.findUnique({
                where: { userId: auth.userId },
                select: { id: true }
            });
            if (!learnerProfile) return NextResponse.json([]);
            learnerFilter = [learnerProfile.id];
        } else if (auth.role === 'PARENT') {
            const parentProfile = await prisma.parentProfile.findUnique({
                where: { userId: auth.userId },
                select: { learnerIds: true }
            });
            if (!parentProfile?.learnerIds?.length) return NextResponse.json([]);
            learnerFilter = parentProfile.learnerIds;
        } else if (auth.role === 'TEACHER') {
            // A subject teacher sees marks for their own learners only.
            learnerFilter = await learnersForAssessment(auth, assessment);
        }

        const grades = await prisma.grade.findMany({
            where: {
                assessmentId,
                assessment: { subject: { schoolId: auth.schoolId as string } },
                ...(learnerFilter ? { learnerId: { in: learnerFilter } } : {}),
            },
            include: {
                learner: {
                    include: { user: { select: { firstName: true, lastName: true, idNumber: true } } }
                }
            }
        });

        return NextResponse.json(grades);
    } catch (error) {
        console.error('Error fetching grades:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

/**
 * Body: { assessmentId, grades: [{ learnerId, score, comments? }] }
 * A score of null (or empty) removes that learner's mark.
 */
export async function POST(req: Request) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const body = await readJson<{ assessmentId?: unknown; grades?: unknown }>(req);
        if (body instanceof NextResponse) return body;
        const assessmentId = typeof body.assessmentId === 'string' ? body.assessmentId : '';
        const grades = body.grades;

        if (!assessmentId || !Array.isArray(grades)) {
            return new NextResponse('Missing required fields', { status: 400 });
        }
        if (grades.length > 2000) {
            return new NextResponse('Too many marks in one save', { status: 400 });
        }

        const assessment = await prisma.assessment.findFirst({
            where: { id: assessmentId, subject: { schoolId: auth.schoolId as string } },
            select: { id: true, subjectId: true, totalMarks: true, released: true, date: true, term: true, year: true }
        });

        if (!assessment) {
            return new NextResponse('Assessment not found', { status: 404 });
        }

        if (!canManageSchool(auth.role) && !(await canAccessSubject(auth, assessment.subjectId))) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        const closed = await closedYearMessage(auth, assessment);
        if (closed) return new NextResponse(closed, { status: 403 });

        // Only learners who take this subject (and, for a subject teacher, are in their classes).
        const allowed = new Set(await learnersForAssessment(auth, assessment));

        const problems: { learnerId: string; error: string }[] = [];
        const toSave: { learnerId: string; score: number; comments: string | null }[] = [];
        const toRemove: string[] = [];
        const seen = new Set<string>();

        for (const raw of grades as IncomingGrade[]) {
            const learnerId = typeof raw?.learnerId === 'string' ? raw.learnerId : '';
            if (!learnerId) {
                problems.push({ learnerId: '', error: 'Missing learner' });
                continue;
            }
            if (seen.has(learnerId)) {
                problems.push({ learnerId, error: 'Learner appears twice' });
                continue;
            }
            seen.add(learnerId);
            if (!allowed.has(learnerId)) {
                problems.push({ learnerId, error: 'Learner does not take this subject in your classes' });
                continue;
            }
            if (raw.score === null || raw.score === undefined || raw.score === '') {
                toRemove.push(learnerId);
                continue;
            }
            const check = checkScore(raw.score, assessment.totalMarks);
            if (!check.ok) {
                problems.push({ learnerId, error: check.error });
                continue;
            }
            const comments =
                typeof raw.comments === 'string' && raw.comments.trim() ? raw.comments.trim().slice(0, 1000) : null;
            toSave.push({ learnerId, score: check.score, comments });
        }

        if (problems.length > 0) {
            return NextResponse.json({ error: 'Some marks could not be saved', problems }, { status: 400 });
        }

        const alreadyMarked = new Set(
            (
                await prisma.grade.findMany({
                    where: { assessmentId, learnerId: { in: toSave.map((g) => g.learnerId) } },
                    select: { learnerId: true },
                })
            ).map((g) => g.learnerId)
        );

        const results = await prisma.$transaction(async (tx: TxClient) => {
            if (toRemove.length > 0) {
                await tx.grade.deleteMany({ where: { assessmentId, learnerId: { in: toRemove } } });
                await tx.assignmentSubmission.updateMany({
                    where: { assessmentId, learnerId: { in: toRemove } },
                    data: { grade: null, gradedAt: null },
                });
            }
            // Keep hand-ins in step with the mark, so the learner sees the same mark there.
            const now = new Date();
            const handedIn = new Set(
                (
                    await tx.assignmentSubmission.findMany({
                        where: { assessmentId, learnerId: { in: toSave.map((g) => g.learnerId) } },
                        select: { learnerId: true },
                    })
                ).map((s) => s.learnerId)
            );
            for (const g of toSave.filter((x) => handedIn.has(x.learnerId))) {
                await tx.assignmentSubmission.updateMany({
                    where: { assessmentId, learnerId: g.learnerId },
                    data: { grade: g.score, feedback: g.comments, gradedAt: now },
                });
            }
            return Promise.all(
                toSave.map((g) =>
                    tx.grade.upsert({
                        where: { assessmentId_learnerId: { assessmentId, learnerId: g.learnerId } },
                        update: { score: g.score, comments: g.comments },
                        create: { assessmentId, learnerId: g.learnerId, score: g.score, comments: g.comments },
                    })
                )
            );
        }, { timeout: 20_000, maxWait: 10_000 });

        if (assessment.released) {
            const newlyMarked = toSave.map((g) => g.learnerId).filter((id) => !alreadyMarked.has(id));
            await notifyMarksAvailable(assessmentId, newlyMarked).catch((e) => console.error('Mark notifications failed', e));
        }

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'UPDATE_GRADES',
            entity: 'ASSESSMENT',
            entityId: assessmentId,
            details: { saved: toSave.length, removed: toRemove.length }
        });

        return NextResponse.json(results);
    } catch (error) {
        console.error('Error saving grades:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
