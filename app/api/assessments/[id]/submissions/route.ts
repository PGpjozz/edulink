import { NextResponse } from 'next/server';
import { closedYearMessage } from '@/lib/closed-year';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canManageSchool } from '@/lib/permissions';
import { canAccessSubject, getLearnersForSubject } from '@/lib/staff-context';
import { learnerTakesSubject } from '@/lib/learner-subjects';
import { checkScore } from '@/lib/grading';
import { checkFileLink } from '@/lib/uploads';
import { notifyMarksAvailable } from '@/lib/marks-notify';

/** Assessment types learners hand work in for. */
const HAND_IN_TYPES = ['ASSIGNMENT', 'PROJECT', 'PRACTICAL'];

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER', 'LEARNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const { id } = await params;

        const assessment = await prisma.assessment.findFirst({
            where: { id, subject: { schoolId: auth.schoolId as string } },
            select: { id: true, subjectId: true, released: true }
        });

        if (!assessment) {
            return new NextResponse('Assessment not found', { status: 404 });
        }

        if (auth.role !== 'LEARNER' && !canManageSchool(auth.role) && !(await canAccessSubject(auth, assessment.subjectId))) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        const where: { assessmentId: string; learnerId?: string | { in: string[] } } = { assessmentId: id };
        if (auth.role === 'LEARNER') {
            const profile = await prisma.learnerProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } });
            if (!profile) return NextResponse.json([]);
            where.learnerId = profile.id;
        } else if (auth.role === 'TEACHER') {
            where.learnerId = { in: (await getLearnersForSubject(auth, assessment.subjectId)).map((l) => l.id) };
        }

        const submissions = await prisma.assignmentSubmission.findMany({
            where,
            include: {
                learner: {
                    include: {
                        user: { select: { firstName: true, lastName: true } }
                    }
                }
            },
            orderBy: { submittedAt: 'desc' }
        });

        if (auth.role === 'LEARNER' && !assessment.released) {
            return NextResponse.json(submissions.map((s) => ({ ...s, grade: null, feedback: null })));
        }
        return NextResponse.json(submissions);
    } catch (error) {
        console.error('Error fetching submissions:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: ['LEARNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const { id } = await params;

        const assessment = await prisma.assessment.findFirst({
            where: { id, subject: { schoolId: auth.schoolId as string } },
            select: { id: true, subjectId: true, type: true }
        });

        if (!assessment) {
            return new NextResponse('Assessment not found', { status: 404 });
        }

        if (!HAND_IN_TYPES.includes(assessment.type)) {
            return new NextResponse('This assessment does not take hand-ins', { status: 400 });
        }

        const body = await readJson<{ fileUrl?: unknown }>(req);
        if (body instanceof NextResponse) return body;
        const link = checkFileLink(body.fileUrl, auth.schoolId as string);
        if (!link.ok) return new NextResponse(link.error, { status: 400 });
        const fileUrl = link.url;

        const profile = await prisma.learnerProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } });
        if (!profile) return new NextResponse('Learner profile not found', { status: 404 });

        if (!(await learnerTakesSubject(auth.schoolId as string, profile.id, assessment.subjectId))) {
            return new NextResponse('You do not take this subject', { status: 403 });
        }

        const existing = await prisma.assignmentSubmission.findUnique({
            where: { assessmentId_learnerId: { assessmentId: id, learnerId: profile.id } },
            select: { grade: true },
        });
        if (existing?.grade != null) {
            return new NextResponse('Your work has already been marked. Ask your teacher to reopen it.', { status: 409 });
        }

        const submission = await prisma.assignmentSubmission.upsert({
            where: {
                assessmentId_learnerId: {
                    assessmentId: id,
                    learnerId: profile.id
                }
            },
            update: {
                fileUrl,
                submittedAt: new Date()
            },
            create: {
                assessmentId: id,
                learnerId: profile.id,
                fileUrl
            }
        });

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'SUBMIT_ASSESSMENT',
            entity: 'ASSIGNMENT_SUBMISSION',
            entityId: submission.id,
            details: { assessmentId: id }
        });

        return NextResponse.json(submission);
    } catch (error) {
        console.error('Error submitting work:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

/**
 * Teacher marks a hand-in. Body: { learnerId, grade, feedback? }.
 * grade null reopens it (removes the mark). The mark is also saved as the
 * learner's mark for the assessment, so it counts in averages and reports.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const { id } = await params;
        const assessment = await prisma.assessment.findFirst({
            where: { id, subject: { schoolId: auth.schoolId as string } },
            select: { id: true, subjectId: true, totalMarks: true, date: true, term: true, year: true }
        });
        if (!assessment) return new NextResponse('Assessment not found', { status: 404 });
        const closed = await closedYearMessage(auth, assessment);
        if (closed) return new NextResponse(closed, { status: 403 });

        if (!canManageSchool(auth.role) && !(await canAccessSubject(auth, assessment.subjectId))) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        const body = await readJson<{ learnerId?: unknown; grade?: unknown; feedback?: unknown }>(req);
        if (body instanceof NextResponse) return body;
        const learnerId = typeof body.learnerId === 'string' ? body.learnerId : '';
        if (!learnerId) return new NextResponse('Learner is required', { status: 400 });

        const allowed = (await getLearnersForSubject(auth, assessment.subjectId)).some((l) => l.id === learnerId);
        if (!allowed) return new NextResponse('Learner does not take this subject in your classes', { status: 403 });

        const submission = await prisma.assignmentSubmission.findUnique({
            where: { assessmentId_learnerId: { assessmentId: id, learnerId } },
            select: { id: true },
        });
        if (!submission) return new NextResponse('This learner has not handed in work', { status: 404 });

        const feedback =
            typeof body.feedback === 'string' && body.feedback.trim() ? body.feedback.trim().slice(0, 2000) : null;

        const reopen = body.grade === null || body.grade === undefined || body.grade === '';
        let score: number | null = null;
        if (!reopen) {
            const check = checkScore(body.grade, assessment.totalMarks);
            if (!check.ok) return new NextResponse(check.error, { status: 400 });
            score = check.score;
        }

        const updated = await prisma.$transaction(async (tx) => {
            const sub = await tx.assignmentSubmission.update({
                where: { id: submission.id },
                data: { grade: score, feedback, gradedAt: score == null ? null : new Date() },
            });
            if (score == null) {
                await tx.grade.deleteMany({ where: { assessmentId: id, learnerId } });
            } else {
                await tx.grade.upsert({
                    where: { assessmentId_learnerId: { assessmentId: id, learnerId } },
                    update: { score, comments: feedback },
                    create: { assessmentId: id, learnerId, score, comments: feedback },
                });
            }
            return sub;
        });

        if (score != null) {
            await notifyMarksAvailable(id, [learnerId]).catch((e) => console.error('Mark notifications failed', e));
        }

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: score == null ? 'REOPEN_SUBMISSION' : 'MARK_SUBMISSION',
            entity: 'ASSIGNMENT_SUBMISSION',
            entityId: submission.id,
            details: { assessmentId: id, learnerId, grade: score },
        });

        return NextResponse.json(updated);
    } catch (error) {
        console.error('Error marking submission:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
