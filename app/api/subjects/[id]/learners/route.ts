import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { canAccessSubject } from '@/lib/staff-context';
import { subjectLearnersForYear } from '@/lib/cohort';
import { loadTermCalendar } from '@/lib/terms-server';
import { termForDate } from '@/lib/terms';
import { assessmentTerm } from '@/lib/grading';
import { prisma } from '@/lib/prisma';

/** GET ?year= or ?assessmentId= (that assessment's year) : the learners who take (or took, that year) a subject. Staff only. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { id: subjectId } = await params;
    if (!(await canAccessSubject(auth, subjectId))) return new NextResponse('Forbidden', { status: 403 });

    try {
        const sp = new URL(req.url).searchParams;
        const calendar = await loadTermCalendar(auth.schoolId as string);
        let year = termForDate(new Date(), calendar).year;
        const asked = Number(sp.get('year'));
        if (Number.isInteger(asked) && asked > 2000) year = asked;
        const assessmentId = sp.get('assessmentId');
        if (assessmentId) {
            const a = await prisma.assessment.findFirst({
                where: { id: assessmentId, subjectId, subject: { schoolId: auth.schoolId as string } },
                select: { date: true, term: true, year: true },
            });
            if (!a) return new NextResponse('Assessment not found', { status: 404 });
            year = assessmentTerm(a, calendar).year;
        }
        const learners = await subjectLearnersForYear(auth, subjectId, year);
        return NextResponse.json(
            learners.map((l) => ({
                id: l.id,
                classId: l.classId,
                class: l.classId ? { id: l.classId, name: l.className ?? '' } : null,
                user: l.user,
            }))
        );
    } catch (error) {
        console.error('Error fetching learners:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
