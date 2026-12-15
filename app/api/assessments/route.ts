import { NextResponse } from 'next/server';
import { closedYearMessage } from '@/lib/closed-year';
import { loadTermCalendar } from '@/lib/terms-server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canAccessSubject } from '@/lib/staff-context';
import { canManageSchool } from '@/lib/permissions';
import { assessmentTerm, checkAssessmentInput } from '@/lib/grading';

export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const subjectId = searchParams.get('subjectId');

    if (!subjectId) {
        return new NextResponse('Subject ID required', { status: 400 });
    }

    try {
        const subject = await prisma.subject.findFirst({
            where: { id: subjectId, schoolId: auth.schoolId as string },
            select: { id: true }
        });

        if (!subject) {
            return new NextResponse('Subject not found', { status: 404 });
        }

        const learnerProfile =
            auth.role === 'LEARNER'
                ? await prisma.learnerProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } })
                : null;

        const assessments = await prisma.assessment.findMany({
            where: {
                subjectId,
                subject: { schoolId: auth.schoolId as string }
            },
            orderBy: { date: 'asc' },
            include: {
                _count: { select: { grades: true, submissions: true } },
                ...(learnerProfile
                    ? {
                          submissions: {
                              where: { learnerId: learnerProfile.id },
                              select: { id: true, fileUrl: true, submittedAt: true, grade: true, feedback: true },
                          },
                      }
                    : {}),
            }
        });

        const calendar = await loadTermCalendar(auth.schoolId as string);
        return NextResponse.json(
            assessments.map((a) => {
                const { term, year } = assessmentTerm(a, calendar);
                const out: Record<string, unknown> = { ...a, term, year };
                if (learnerProfile) {
                    const subs = (a as typeof a & { submissions?: Array<Record<string, unknown>> }).submissions ?? [];
                    const mine = subs[0] ?? null;
                    // Hide the hand-in mark until the teacher releases marks.
                    out.mySubmission = mine && !a.released ? { ...mine, grade: null, feedback: null } : mine;
                    delete out.submissions;
                }
                return out;
            })
        );
    } catch (error) {
        console.error('Error fetching assessments:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

export async function POST(req: Request) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const body = await readJson<Record<string, unknown>>(req);
        if (body instanceof NextResponse) return body;
        const subjectId = typeof body.subjectId === 'string' ? body.subjectId : '';

        if (!subjectId) {
            return new NextResponse('Subject is required', { status: 400 });
        }

        const subject = await prisma.subject.findFirst({
            where: { id: subjectId, schoolId: auth.schoolId as string },
            select: { id: true }
        });

        if (!subject) {
            return new NextResponse('Subject not found', { status: 404 });
        }

        if (!canManageSchool(auth.role) && !(await canAccessSubject(auth, subjectId))) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        const checked = checkAssessmentInput(body, false, await loadTermCalendar(auth.schoolId as string));
        if (!checked.ok) return new NextResponse(checked.error, { status: 400 });
        const d = checked.data;
        const closed = await closedYearMessage(auth, { date: d.date!, term: d.term, year: d.year });
        if (closed) return new NextResponse(closed, { status: 403 });

        const assessment = await prisma.assessment.create({
            data: {
                subjectId,
                title: d.title!,
                type: d.type!,
                totalMarks: d.totalMarks!,
                weight: d.weight!,
                date: d.date!,
                term: d.term,
                year: d.year,
                released: d.released ?? true,
            }
        });

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'CREATE_ASSESSMENT',
            entity: 'ASSESSMENT',
            entityId: assessment.id,
            details: { subjectId, title: assessment.title, type: assessment.type }
        });

        return NextResponse.json(assessment);
    } catch (error) {
        console.error('Error creating assessment:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
