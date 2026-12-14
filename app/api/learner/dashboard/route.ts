import { NextResponse } from 'next/server';
import { loadTermCalendar } from '@/lib/terms-server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { resolveLearnerAccess } from '@/lib/parent-access';
import { parseTermQuery } from '@/lib/grading';
import { learnerResults } from '@/lib/learner-results';

/** Learner (or parent's child) progress for a term (?term=1..4&year=) or the year (?term=year). */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const access = await resolveLearnerAccess(auth, searchParams.get('childId'));
    if (!access.ok) return access.response;

    const learnerUserId = access.learnerUserId;

    try {
        const learnerProfile = await prisma.learnerProfile.findUnique({
            where: { userId: learnerUserId },
            include: {
                class: true,
                user: { select: { firstName: true, lastName: true, schoolId: true } },
            },
        });

        if (!learnerProfile?.user || learnerProfile.user.schoolId !== auth.schoolId) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        if (!learnerProfile.class) {
            return NextResponse.json({ learner: null, subjects: [] });
        }

        const calendar = await loadTermCalendar(auth.schoolId as string);
        const period = parseTermQuery(searchParams, new Date(), calendar);
        const closed = await prisma.learnerClassHistory.findUnique({
            where: { learnerId_year: { learnerId: learnerProfile.id, year: period.year } },
            select: { id: true },
        });
        const subjects = await learnerResults(
            auth.schoolId as string,
            { id: learnerProfile.id, class: learnerProfile.class },
            period,
            calendar,
            { closedYear: !!closed }
        );

        return NextResponse.json({
            learner: {
                id: learnerProfile.id,
                name: `${learnerProfile.user.firstName} ${learnerProfile.user.lastName}`,
                grade: learnerProfile.class.grade,
                className: learnerProfile.class.name,
                timetable: learnerProfile.class.timetable,
            },
            period: { term: period.term, year: period.year, label: period.label },
            subjects,
        });
    } catch (error) {
        console.error('Error loading learner dashboard:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
