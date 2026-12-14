import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { resolveCommentScope } from '@/lib/report-comment-scope';
import { cleanComment, draftComment } from '@/lib/report-comments';
import { loadAttendanceRates, loadTermMarks, overallForTerm } from '@/lib/term-marks';
import { loadTermCalendar } from '@/lib/terms-server';
import { termForDate } from '@/lib/terms';

const STAFF = ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'];

function readPeriod(term: unknown, year: unknown, fallback: { term: number; year: number }) {
    const t = Number(term);
    const y = Number(year);
    return {
        term: Number.isInteger(t) && t >= 1 && t <= 4 ? t : fallback.term,
        year: Number.isInteger(y) && y > 2000 && y < 2200 ? y : fallback.year,
    };
}

/** GET ?subjectId= or ?classId=, &term=&year= : learners with marks, attendance, saved comment and a draft. */
export async function GET(req: Request) {
    const auth = await requireAuth({ roles: STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;

    try {
        const sp = new URL(req.url).searchParams;
        const calendar = await loadTermCalendar(schoolId);
        const { term, year } = readPeriod(sp.get('term'), sp.get('year'), termForDate(new Date(), calendar));
        const scope = await resolveCommentScope(auth, { subjectId: sp.get('subjectId'), classId: sp.get('classId'), year });
        if (!scope) return new NextResponse('Not found or not allowed', { status: 404 });
        const learnerIds = scope.learners.map((l) => l.id);
        const tone = (['formal', 'encouraging', 'brief'] as const).find((t) => t === sp.get('tone')) ?? 'formal';

        const [marks, attendance, saved] = await Promise.all([
            loadTermMarks({ schoolId, learnerIds, subjectIds: scope.subjectIds, year, calendar }),
            loadAttendanceRates(learnerIds, term, year, calendar),
            prisma.reportComment.findMany({
                where: { schoolId, learnerId: { in: learnerIds }, subjectKey: scope.subjectKey, term, year },
                select: { learnerId: true, comment: true, updatedAt: true },
            }),
        ]);
        const savedBy = new Map(saved.map((c) => [c.learnerId, c]));

        const markOf = (learnerId: string, t: number) =>
            scope.kind === 'subject'
                ? marks.get(learnerId)?.get(scope.subjectKey)?.get(t) ?? null
                : overallForTerm(marks, learnerId, t, scope.subjectIds);

        return NextResponse.json({
            title: scope.title,
            kind: scope.kind,
            term,
            year,
            learners: scope.learners.map((l) => {
                const mark = markOf(l.id, term);
                const previousMark = term > 1 ? markOf(l.id, term - 1) : null;
                const attendanceRate = attendance.get(l.id) ?? null;
                const s = savedBy.get(l.id);
                return {
                    id: l.id,
                    name: `${l.firstName} ${l.lastName}`,
                    className: l.className,
                    mark,
                    previousMark,
                    attendanceRate,
                    comment: s?.comment ?? '',
                    savedAt: s?.updatedAt ?? null,
                    draft: draftComment({
                        firstName: l.firstName,
                        mark,
                        previousMark,
                        attendanceRate,
                        subjectName: scope.subjectName,
                        tone,
                    }),
                };
            }),
        });
    } catch (error) {
        console.error('Error loading report comments:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

/** PUT { subjectId | classId, term, year, comments: [{ learnerId, comment }] }. An empty comment deletes it. */
export async function PUT(req: Request) {
    const auth = await requireAuth({ roles: STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;

    try {
        const body = await readJson<{
            subjectId?: string;
            classId?: string;
            term?: unknown;
            year?: unknown;
            comments?: unknown;
        }>(req);
        if (body instanceof NextResponse) return body;

        const calendar = await loadTermCalendar(schoolId);
        const { term, year } = readPeriod(body.term, body.year, termForDate(new Date(), calendar));
        const scope = await resolveCommentScope(auth, { subjectId: body.subjectId, classId: body.classId, year });
        if (!scope) return new NextResponse('Not found or not allowed', { status: 404 });
        if (!Array.isArray(body.comments) || body.comments.length > 500) {
            return new NextResponse('Invalid comments', { status: 400 });
        }

        const allowed = new Set(scope.learners.map((l) => l.id));
        const upserts: { learnerId: string; comment: string }[] = [];
        const removals: string[] = [];
        for (const raw of body.comments as { learnerId?: unknown; comment?: unknown }[]) {
            const learnerId = typeof raw?.learnerId === 'string' ? raw.learnerId : '';
            if (!allowed.has(learnerId)) return new NextResponse('A learner is not in this subject or class', { status: 400 });
            const comment = cleanComment(raw.comment);
            if (comment) upserts.push({ learnerId, comment });
            else removals.push(learnerId);
        }

        await prisma.$transaction(
            async (tx) => {
                if (removals.length) {
                    await tx.reportComment.deleteMany({
                        where: { schoolId, learnerId: { in: removals }, subjectKey: scope.subjectKey, term, year },
                    });
                }
                for (const u of upserts) {
                    await tx.reportComment.upsert({
                        where: {
                            learnerId_subjectKey_term_year: { learnerId: u.learnerId, subjectKey: scope.subjectKey, term, year },
                        },
                        update: { comment: u.comment, authorId: auth.userId },
                        create: {
                            schoolId,
                            learnerId: u.learnerId,
                            subjectKey: scope.subjectKey,
                            term,
                            year,
                            comment: u.comment,
                            authorId: auth.userId,
                        },
                    });
                }
            },
            { timeout: 20_000, maxWait: 10_000 }
        );

        await writeAuditLog({
            schoolId,
            userId: auth.userId,
            action: 'SAVE_REPORT_COMMENTS',
            entity: scope.kind === 'subject' ? 'SUBJECT' : 'CLASS',
            entityId: body.subjectId || body.classId || '',
            details: { term, year, saved: upserts.length, removed: removals.length },
        });

        return NextResponse.json({ saved: upserts.length, removed: removals.length });
    } catch (error) {
        console.error('Error saving report comments:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
