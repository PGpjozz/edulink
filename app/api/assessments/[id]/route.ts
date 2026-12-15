import { NextResponse } from 'next/server';
import { closedYearMessage } from '@/lib/closed-year';
import { loadTermCalendar } from '@/lib/terms-server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog, type AuthContext } from '@/lib/api-auth';
import { canAccessSubject } from '@/lib/staff-context';
import { canManageSchool } from '@/lib/permissions';
import { assessmentTerm, checkAssessmentInput } from '@/lib/grading';
import { notifyMarksAvailable } from '@/lib/marks-notify';

const STAFF = ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'];

async function loadForStaff(auth: AuthContext, id: string) {
    const assessment = await prisma.assessment.findFirst({
        where: { id, subject: { schoolId: auth.schoolId as string } },
        include: { subject: { select: { id: true, name: true, grade: true } } },
    });
    if (!assessment) return { error: new NextResponse('Assessment not found', { status: 404 }) };
    if (!canManageSchool(auth.role) && !(await canAccessSubject(auth, assessment.subjectId))) {
        return { error: new NextResponse('Forbidden', { status: 403 }) };
    }
    return { assessment };
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const { id } = await params;

    const found = await loadForStaff(auth, id);
    if (found.error) return found.error;
    const { term, year } = assessmentTerm(found.assessment, await loadTermCalendar(auth.schoolId as string));
    return NextResponse.json({ ...found.assessment, term, year });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const { id } = await params;

    try {
        const found = await loadForStaff(auth, id);
        if (found.error) return found.error;
        const closed = await closedYearMessage(auth, found.assessment);
        if (closed) return new NextResponse(closed, { status: 403 });

        const body = await readJson<Record<string, unknown>>(req);
        if (body instanceof NextResponse) return body;

        const checked = checkAssessmentInput(body, true);
        if (!checked.ok) return new NextResponse(checked.error, { status: 400 });
        const data = checked.data;
        if (Object.keys(data).length === 0) {
            return new NextResponse('Nothing to change', { status: 400 });
        }

        if (data.totalMarks !== undefined && data.totalMarks < found.assessment.totalMarks) {
            const top = await prisma.grade.aggregate({
                where: { assessmentId: id },
                _max: { score: true },
            });
            const topSub = await prisma.assignmentSubmission.aggregate({
                where: { assessmentId: id },
                _max: { grade: true },
            });
            const highest = Math.max(top._max.score ?? 0, topSub._max.grade ?? 0);
            if (highest > data.totalMarks) {
                return new NextResponse(
                    `A learner already has ${highest} marks. Total marks cannot be lower than that.`,
                    { status: 400 }
                );
            }
        }

        // Moving the date without choosing a term keeps the term in step with the date.
        const calendar = await loadTermCalendar(auth.schoolId as string);
        if (data.date && data.term === undefined && body.term === undefined) {
            const t = assessmentTerm({ date: data.date }, calendar);
            data.term = t.term;
            data.year = data.year ?? t.year;
        }

        const updated = await prisma.assessment.update({ where: { id }, data });

        if (!found.assessment.released && updated.released) {
            await notifyMarksAvailable(id).catch((e) => console.error('Mark notifications failed', e));
        }

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'UPDATE_ASSESSMENT',
            entity: 'ASSESSMENT',
            entityId: id,
            details: { changed: Object.keys(data) },
        });

        const { term, year } = assessmentTerm(updated, calendar);
        return NextResponse.json({ ...updated, term, year });
    } catch (error) {
        console.error('Error updating assessment:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const { id } = await params;

    try {
        const found = await loadForStaff(auth, id);
        if (found.error) return found.error;
        const closed = await closedYearMessage(auth, found.assessment);
        if (closed) return new NextResponse(closed, { status: 403 });

        const [grades, submissions] = await prisma.$transaction([
            prisma.grade.deleteMany({ where: { assessmentId: id } }),
            prisma.assignmentSubmission.deleteMany({ where: { assessmentId: id } }),
            prisma.assessment.delete({ where: { id } }),
        ]);

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'DELETE_ASSESSMENT',
            entity: 'ASSESSMENT',
            entityId: id,
            details: {
                title: found.assessment.title,
                subjectId: found.assessment.subjectId,
                marksDeleted: grades.count,
                handInsDeleted: submissions.count,
            },
        });

        return NextResponse.json({ ok: true, marksDeleted: grades.count, handInsDeleted: submissions.count });
    } catch (error) {
        console.error('Error deleting assessment:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
