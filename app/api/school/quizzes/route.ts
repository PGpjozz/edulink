import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { getStaffContext } from '@/lib/staff-context';
import { canManageSchool } from '@/lib/permissions';
import { checkQuizInput, type QuizInput } from '@/lib/quiz-input';

export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const subjectId = searchParams.get('subjectId');

    try {
        const where: {
            subjectId?: string | { in: string[] };
            isPublished?: boolean;
            subject: { schoolId: string; grade?: string };
        } = {
            subject: { schoolId: auth.schoolId as string },
        };

        if (!canManageSchool(auth.role) && auth.role !== 'LEARNER') {
            const ctx = await getStaffContext(auth);
            where.subjectId = { in: ctx.assignedSubjectIds };
        }

        if (subjectId) {
            if (!canManageSchool(auth.role) && auth.role !== 'LEARNER') {
                const ctx = await getStaffContext(auth);
                if (!ctx.assignedSubjectIds.includes(subjectId)) {
                    return NextResponse.json([], { status: 200 });
                }
            }
            where.subjectId = subjectId;
        }

        if (auth.role === 'LEARNER') {
            where.isPublished = true;
            const learnerProfile = await prisma.learnerProfile.findUnique({
                where: { userId: auth.userId },
                include: { class: true }
            });
            if (learnerProfile?.class?.grade) {
                where.subject.grade = learnerProfile.class.grade;
            }
        }

        const quizzes = await prisma.quiz.findMany({
            where,
            include: {
                subject: { select: { name: true, grade: true } },
                _count: { select: { questions: true, attempts: true } }
            },
            orderBy: { createdAt: 'desc' }
        });

        return NextResponse.json(quizzes);
    } catch (error) {
        console.error('Quiz GET Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const body = await readJson<QuizInput>(req);
        if (body instanceof NextResponse) return body;
        const checked = checkQuizInput(body);
        if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
        const { title, description, subjectId, timeLimit, questions } = checked.quiz;

        const subject = await prisma.subject.findFirst({
            where: { id: subjectId, schoolId: auth.schoolId as string },
            select: { id: true }
        });
        if (!subject) {
            return NextResponse.json({ error: 'Subject not found' }, { status: 404 });
        }

        if (!canManageSchool(auth.role)) {
            const ctx = await getStaffContext(auth);
            if (!ctx.assignedSubjectIds.includes(subjectId)) {
                return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
            }
        }

        const quiz = await prisma.quiz.create({
            data: {
                title,
                description,
                subjectId,
                timeLimit,
                isPublished: Boolean((body as { publish?: boolean }).publish),
                questions: {
                    create: questions.map((q) => ({
                        text: q.text,
                        points: q.points,
                        options: { create: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })) }
                    }))
                }
            },
            include: {
                questions: {
                    include: { options: true }
                }
            }
        });

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'CREATE_QUIZ',
            entity: 'QUIZ',
            entityId: quiz.id,
            details: { subjectId, title }
        });

        return NextResponse.json(quiz);
    } catch (error) {
        console.error('Quiz POST Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

export async function PATCH(req: Request) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const body = await readJson<{ quizId?: string; isPublished?: boolean }>(req);
        if (body instanceof NextResponse) return body;
        const { quizId, isPublished } = body;
        if (!quizId || typeof isPublished !== 'boolean') {
            return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
        }
        const quiz = await prisma.quiz.findFirst({
            where: { id: quizId, subject: { schoolId: auth.schoolId as string } },
            select: { id: true, subjectId: true }
        });
        if (!quiz) {
            return NextResponse.json({ error: 'Not found' }, { status: 404 });
        }

        if (!canManageSchool(auth.role)) {
            const ctx = await getStaffContext(auth);
            if (!ctx.assignedSubjectIds.includes(quiz.subjectId)) {
                return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
            }
        }

        const result = await prisma.quiz.update({
            where: { id: quizId },
            data: { isPublished },
            include: { _count: { select: { questions: true, attempts: true } } }
        });
        return NextResponse.json(result);
    } catch (error) {
        console.error('Quiz PATCH Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
