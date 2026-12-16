import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog, type AuthContext } from '@/lib/api-auth';
import { getStaffContext } from '@/lib/staff-context';
import { canManageSchool, isStaffRole } from '@/lib/permissions';
import { checkQuizInput, lockedQuizChange, type QuizInput } from '@/lib/quiz-input';

const QUIZ_EDITORS = ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'];

/** Staff may change a quiz in a subject they teach or lead; school leaders may change any. */
async function canEditSubject(auth: AuthContext, subjectId: string) {
    if (canManageSchool(auth.role)) return true;
    const ctx = await getStaffContext(auth);
    return ctx.assignedSubjectIds.includes(subjectId);
}

export async function GET(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const { id } = await params;
        const quiz = await prisma.quiz.findFirst({
            where: { id, subject: { schoolId: auth.schoolId as string } },
            include: {
                subject: { select: { grade: true, schoolId: true } },
                questions: {
                    include: { options: { orderBy: { id: 'asc' } } },
                    orderBy: { id: 'asc' },
                },
                _count: { select: { attempts: true } },
            }
        });

        if (!quiz) return NextResponse.json({ error: 'Quiz not found' }, { status: 404 });

        if (auth.role !== 'LEARNER' && !isStaffRole(auth.role)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        if (auth.role === 'LEARNER') {
            if (!quiz.isPublished) {
                return NextResponse.json({ error: 'Quiz not available' }, { status: 403 });
            }

            const learnerProfile = await prisma.learnerProfile.findUnique({
                where: { userId: auth.userId },
                include: { class: true }
            });

            if (!learnerProfile?.class) {
                return NextResponse.json({ error: 'Learner profile not found' }, { status: 404 });
            }

            if (quiz.subject.grade !== learnerProfile.class.grade) {
                return NextResponse.json({ error: 'Quiz not available for your grade' }, { status: 403 });
            }

            quiz.questions.forEach(q => {
                q.options.forEach(o => {
                    delete (o as { isCorrect?: boolean }).isCorrect;
                });
            });
        }

        return NextResponse.json(quiz);
    } catch (error) {
        console.error('Quiz GET Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

export async function POST(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const auth = await requireAuth({ roles: ['LEARNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const { id } = await params;
        const body = await readJson<{ answers?: Record<string, string> }>(req);
        if (body instanceof NextResponse) return body;
        const answers = body.answers ?? {}; // { questionId: optionId }

        const quiz = await prisma.quiz.findFirst({
            where: { id, subject: { schoolId: auth.schoolId as string } },
            include: {
                subject: { select: { grade: true } },
                questions: { include: { options: true } }
            }
        });

        if (!quiz) return NextResponse.json({ error: 'Quiz not found' }, { status: 404 });

        if (!quiz.isPublished) {
            return NextResponse.json({ error: 'Quiz not available' }, { status: 403 });
        }

        const learnerProfile = await prisma.learnerProfile.findUnique({
            where: { userId: auth.userId },
            include: { class: true }
        });

        if (!learnerProfile) {
            return NextResponse.json({ error: 'Learner profile not found' }, { status: 404 });
        }

        if (quiz.subject.grade !== learnerProfile.class?.grade) {
            return NextResponse.json({ error: 'Quiz not available for your grade' }, { status: 403 });
        }

        // 1. Calculate Score
        let totalPoints = 0;
        let earnedPoints = 0;

        const quizAnswersData: { questionId: string; selectedOptionId: string }[] = [];

        for (const question of quiz.questions) {
            totalPoints += question.points;
            const selectedOptionId = answers[question.id];
            const correctOption = question.options.find(o => o.isCorrect);

            if (selectedOptionId === correctOption?.id) {
                earnedPoints += question.points;
            }

            if (selectedOptionId) {
                quizAnswersData.push({
                    questionId: question.id,
                    selectedOptionId: selectedOptionId
                });
            }
        }

        const scorePercentage = totalPoints > 0 ? (earnedPoints / totalPoints) * 100 : 0;

        // 2. Save Attempt & Answers
        const attempt = await prisma.quizAttempt.create({
            data: {
                quizId: quiz.id,
                learnerId: learnerProfile.id,
                score: scorePercentage,
                completedAt: new Date(),
                answers: {
                    create: quizAnswersData
                }
            }
        });

        return NextResponse.json({ attempt, scorePercentage });
    } catch (error) {
        console.error('Quiz Submission Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

/** Edit a quiz. After learners have written it, only wording, title, description and time limit can change. */
export async function PUT(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const auth = await requireAuth({ roles: QUIZ_EDITORS, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const { id } = await params;
        const body = await readJson<QuizInput & { publish?: boolean }>(req);
        if (body instanceof NextResponse) return body;

        const quiz = await prisma.quiz.findFirst({
            where: { id, subject: { schoolId: auth.schoolId as string } },
            include: {
                questions: { include: { options: { select: { id: true, isCorrect: true } } } },
                _count: { select: { attempts: true } },
            },
        });
        if (!quiz) return NextResponse.json({ error: 'Quiz not found' }, { status: 404 });
        if (!(await canEditSubject(auth, quiz.subjectId))) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const checked = checkQuizInput({ ...body, subjectId: body.subjectId || quiz.subjectId });
        if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
        const next = checked.quiz;

        if (next.subjectId !== quiz.subjectId) {
            const subject = await prisma.subject.findFirst({
                where: { id: next.subjectId, schoolId: auth.schoolId as string },
                select: { id: true },
            });
            if (!subject || !(await canEditSubject(auth, next.subjectId))) {
                return NextResponse.json({ error: 'Subject not found' }, { status: 404 });
            }
        }

        const written = quiz._count.attempts > 0;
        if (written) {
            if (next.subjectId !== quiz.subjectId) {
                return NextResponse.json({ error: 'Learners have already written this quiz, so its subject cannot change.' }, { status: 409 });
            }
            const reason = lockedQuizChange(quiz.questions, next.questions);
            if (reason) return NextResponse.json({ error: reason }, { status: 409 });
        }

        const storedIds = new Set(quiz.questions.map((q) => q.id));
        const storedOptionIds = new Set(quiz.questions.flatMap((q) => q.options.map((o) => o.id)));

        await prisma.$transaction(async (tx) => {
            await tx.quiz.update({
                where: { id: quiz.id },
                data: {
                    title: next.title,
                    description: next.description,
                    subjectId: next.subjectId,
                    timeLimit: next.timeLimit,
                    ...(typeof body.publish === 'boolean' ? { isPublished: body.publish } : {}),
                },
            });

            const keptQuestionIds = next.questions.map((q) => q.id).filter((qid): qid is string => !!qid && storedIds.has(qid));
            await tx.quizQuestion.deleteMany({ where: { quizId: quiz.id, id: { notIn: keptQuestionIds } } });

            for (const q of next.questions) {
                if (q.id && storedIds.has(q.id)) {
                    await tx.quizQuestion.update({ where: { id: q.id }, data: { text: q.text, points: q.points } });
                    const keptOptionIds = q.options.map((o) => o.id).filter((oid): oid is string => !!oid && storedOptionIds.has(oid));
                    await tx.quizOption.deleteMany({ where: { questionId: q.id, id: { notIn: keptOptionIds } } });
                    for (const o of q.options) {
                        if (o.id && storedOptionIds.has(o.id)) {
                            await tx.quizOption.update({ where: { id: o.id }, data: { text: o.text, isCorrect: o.isCorrect } });
                        } else {
                            await tx.quizOption.create({ data: { questionId: q.id, text: o.text, isCorrect: o.isCorrect } });
                        }
                    }
                } else {
                    await tx.quizQuestion.create({
                        data: {
                            quizId: quiz.id,
                            text: q.text,
                            points: q.points,
                            options: { create: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })) },
                        },
                    });
                }
            }
        }, { timeout: 20000, maxWait: 10000 });

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'UPDATE_QUIZ',
            entity: 'QUIZ',
            entityId: quiz.id,
            details: { title: next.title, questions: next.questions.length },
        });

        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error('Quiz PUT Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

/** Delete a quiz and its results. */
export async function DELETE(
    _req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const auth = await requireAuth({ roles: QUIZ_EDITORS, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const { id } = await params;
        const quiz = await prisma.quiz.findFirst({
            where: { id, subject: { schoolId: auth.schoolId as string } },
            select: { id: true, title: true, subjectId: true, _count: { select: { attempts: true } } },
        });
        if (!quiz) return NextResponse.json({ error: 'Quiz not found' }, { status: 404 });
        if (!(await canEditSubject(auth, quiz.subjectId))) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        await prisma.quiz.delete({ where: { id: quiz.id } });
        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'DELETE_QUIZ',
            entity: 'QUIZ',
            entityId: quiz.id,
            details: { title: quiz.title, attempts: quiz._count.attempts },
        });
        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error('Quiz DELETE Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
