import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { canManageSchool } from '@/lib/permissions';
import { canAccessSubject, getLearnersForSubject, getStaffContext } from '@/lib/staff-context';
import { capsLevel } from '@/lib/caps';
import { assessmentTerm, toPercent, weightedAverage } from '@/lib/grading';
import { subjectIdsForLearnerClass } from '@/lib/learner-subjects';
import { loadTermMarks } from '@/lib/term-marks';
import { loadTermCalendar } from '@/lib/terms-server';
import { termForDate } from '@/lib/terms';

/**
 * Mark schedules for capturing marks in SA-SAMS or filing.
 * GET ?classId=&term=&year=            class schedule: term mark per subject
 * GET ?classId=&subjectId=&term=&year= subject schedule: each task's mark and the term mark
 * Returns JSON { title, columns, rows }; the page turns it into CSV or print.
 */
export async function GET(req: Request) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;

    try {
        const sp = new URL(req.url).searchParams;
        const classId = sp.get('classId') ?? '';
        const subjectId = sp.get('subjectId');
        const calendar = await loadTermCalendar(schoolId);
        const now = termForDate(new Date(), calendar);
        const term = Math.min(4, Math.max(1, Number(sp.get('term')) || now.term));
        const year = Number(sp.get('year')) || now.year;

        const klass = await prisma.class.findFirst({
            where: { id: classId, schoolId },
            select: {
                id: true,
                name: true,
                grade: true,
                teacherProfileId: true,
                learners: {
                    select: { id: true, user: { select: { firstName: true, lastName: true, idNumber: true } } },
                    orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
                },
            },
        });
        if (!klass) return new NextResponse('Class not found', { status: 404 });

        const base = (l: (typeof klass.learners)[number]) => [l.user.lastName, l.user.firstName, l.user.idNumber ?? ''];
        const baseCols = ['Surname', 'First name', 'ID number'];

        if (subjectId) {
            if (!(await canAccessSubject(auth, subjectId))) return new NextResponse('Forbidden', { status: 403 });
            if (auth.role === 'TEACHER') {
                // A subject teacher only gets learners they teach this subject to.
                const mine = new Set((await getLearnersForSubject(auth, subjectId)).map((l) => l.id));
                klass.learners = klass.learners.filter((l) => mine.has(l.id));
                if (klass.learners.length === 0) return new NextResponse('You do not teach this subject to this class', { status: 403 });
            }
            const subject = await prisma.subject.findFirst({ where: { id: subjectId, schoolId }, select: { name: true } });
            if (!subject) return new NextResponse('Subject not found', { status: 404 });

            const learnerIds = klass.learners.map((l) => l.id);
            const assessments = (
                await prisma.assessment.findMany({
                    where: { subjectId },
                    orderBy: { date: 'asc' },
                    select: {
                        id: true, title: true, date: true, term: true, year: true, weight: true, totalMarks: true,
                        grades: { where: { learnerId: { in: learnerIds } }, select: { learnerId: true, score: true } },
                    },
                })
            ).filter((a) => {
                const t = assessmentTerm(a, calendar);
                return t.term === term && t.year === year;
            });

            const rows = klass.learners.map((l) => {
                const marks = assessments.map((a) => a.grades.find((g) => g.learnerId === l.id)?.score ?? null);
                const avg = weightedAverage(
                    assessments.map((a, i) => ({ percent: toPercent(marks[i], a.totalMarks), weight: a.weight }))
                );
                const mark = avg == null ? null : Math.round(avg);
                return [...base(l), ...marks.map((m) => (m == null ? '' : m)), mark ?? '', mark == null ? '' : capsLevel(mark).level];
            });

            return NextResponse.json({
                title: `${subject.name} · ${klass.name} · Term ${term} ${year}`,
                fileName: `${subject.name}_${klass.name}_T${term}_${year}`,
                columns: [
                    ...baseCols,
                    ...assessments.map((a) => `${a.title} (/${a.totalMarks}, w${a.weight})`),
                    'Term mark %',
                    'CAPS level',
                ],
                rows,
            });
        }

        // Class schedule: managers and the class teacher.
        if (!canManageSchool(auth.role)) {
            const ctx = await getStaffContext(auth);
            if (!ctx.teacherProfileId || ctx.teacherProfileId !== klass.teacherProfileId) {
                return new NextResponse('Only the class teacher or management can download the class schedule', { status: 403 });
            }
        }

        const learnerIds = klass.learners.map((l) => l.id);
        const subjectIds = await subjectIdsForLearnerClass(schoolId, { id: klass.id, grade: klass.grade });
        const subjects = await prisma.subject.findMany({
            where: { id: { in: subjectIds } },
            select: { id: true, name: true },
            orderBy: { name: 'asc' },
        });
        const marks = await loadTermMarks({ schoolId, learnerIds, subjectIds, year, calendar });

        const rows = klass.learners.map((l) => {
            const values = subjects.map((s) => marks.get(l.id)?.get(s.id)?.get(term) ?? null);
            const have = values.filter((v): v is number => v != null);
            const avg = have.length ? Math.round(have.reduce((a, b) => a + b, 0) / have.length) : null;
            return [...base(l), ...values.map((v) => (v == null ? '' : v)), avg ?? ''];
        });

        return NextResponse.json({
            title: `Class ${klass.name} · Term ${term} ${year}`,
            fileName: `Class_${klass.name}_T${term}_${year}`,
            columns: [...baseCols, ...subjects.map((s) => `${s.name} %`), 'Average %'],
            rows,
            subjects,
        });
    } catch (error) {
        console.error('Mark schedule failed:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
