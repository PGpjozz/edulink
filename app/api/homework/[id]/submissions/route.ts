import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson } from '@/lib/api-auth';
import { checkFileLink } from '@/lib/uploads';
import { isStaffRole } from '@/lib/permissions';
import { canViewHomework } from '@/lib/homework';
import { notifyHomeworkMarked } from '@/lib/homework-notify';

/** POST (learner): hand in or update their own work. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { id: homeworkId } = await params;

    if (auth.role !== 'LEARNER') {
        return NextResponse.json({ error: 'Only learners can submit' }, { status: 403 });
    }

    const homework = await prisma.homework.findFirst({
        where: { id: homeworkId, schoolId: auth.schoolId! },
    });
    if (!homework) return new NextResponse('Not found', { status: 404 });

    const learner = await prisma.learnerProfile.findUnique({
        where: { userId: auth.userId },
        select: { id: true, classId: true },
    });
    if (!learner) return NextResponse.json({ error: 'Learner profile not found' }, { status: 400 });
    if (homework.classId && homework.classId !== learner.classId) {
        return NextResponse.json({ error: 'This homework is for another class' }, { status: 403 });
    }

    const body = await readJson<{ note?: string; fileUrl?: string }>(req);
    if (body instanceof NextResponse) return body;

    let fileUrl: string | null = null;
    if (body.fileUrl?.trim()) {
        const link = checkFileLink(body.fileUrl, auth.schoolId!);
        if (!link.ok) return NextResponse.json({ error: link.error }, { status: 400 });
        fileUrl = link.url;
    }
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 5000) : undefined;
    if (!fileUrl && !note) {
        return NextResponse.json({ error: 'Add a note, a file or a link' }, { status: 400 });
    }

    const submission = await prisma.homeworkSubmission.upsert({
        where: { homeworkId_learnerId: { homeworkId, learnerId: learner.id } },
        create: {
            homeworkId,
            learnerId: learner.id,
            note: note ?? null,
            fileUrl,
        },
        update: {
            note: note ?? undefined,
            fileUrl: fileUrl ?? undefined,
            submittedAt: new Date(),
        },
    });

    return NextResponse.json(submission);
}

type MarkInput = { learnerId?: string; grade?: number | string | null; feedback?: string | null };

/**
 * PATCH (staff): mark one learner ({ learnerId, grade, feedback }) or many
 * ({ marks: [...] }). A learner in the class who handed in on paper can be
 * marked without an online submission. Grade is a percentage 0-100; null clears it.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { id: homeworkId } = await params;
    const body = await readJson<MarkInput & { marks?: MarkInput[] }>(req);
    if (body instanceof NextResponse) return body;

    const homework = await canViewHomework(auth, homeworkId);
    if (!homework) return new NextResponse('Not found', { status: 404 });

    const marks = Array.isArray(body.marks) ? body.marks : [body];
    if (marks.length === 0 || marks.length > 500) return NextResponse.json({ error: 'Nothing to save' }, { status: 400 });

    const parsed: { learnerId: string; grade: number | null | undefined; feedback: string | null | undefined }[] = [];
    for (const m of marks) {
        if (!m.learnerId) return NextResponse.json({ error: 'learnerId required' }, { status: 400 });
        let grade: number | null | undefined;
        if (m.grade === null || m.grade === '') grade = null;
        else if (m.grade !== undefined) {
            grade = Number(m.grade);
            if (!Number.isFinite(grade) || grade < 0 || grade > 100) {
                return NextResponse.json({ error: 'Marks are percentages from 0 to 100' }, { status: 400 });
            }
        }
        const feedback = m.feedback === undefined ? undefined : m.feedback?.trim().slice(0, 2000) || null;
        parsed.push({ learnerId: m.learnerId, grade, feedback });
    }

    // Only learners in the class (or who already handed in) can be marked.
    const ids = parsed.map((p) => p.learnerId);
    const [inClass, existing] = await Promise.all([
        homework.classId
            ? prisma.learnerProfile.findMany({ where: { id: { in: ids }, classId: homework.classId }, select: { id: true } })
            : Promise.resolve([] as { id: string }[]),
        prisma.homeworkSubmission.findMany({ where: { homeworkId, learnerId: { in: ids } }, select: { learnerId: true } }),
    ]);
    const allowed = new Set([...inClass.map((l) => l.id), ...existing.map((s) => s.learnerId)]);
    const refused = ids.filter((id) => !allowed.has(id));
    if (refused.length) {
        return NextResponse.json({ error: 'Some learners are not in this class' }, { status: 400 });
    }

    // Learners whose mark is new or different get told.
    const before = new Map(
        (await prisma.homeworkSubmission.findMany({ where: { homeworkId, learnerId: { in: ids } }, select: { learnerId: true, grade: true } }))
            .map((s) => [s.learnerId, s.grade])
    );
    const markChanged = parsed
        .filter((p) => p.grade != null && p.grade !== before.get(p.learnerId))
        .map((p) => p.learnerId);

    const saved = await prisma.$transaction(
        parsed.map((p) =>
            prisma.homeworkSubmission.upsert({
                where: { homeworkId_learnerId: { homeworkId, learnerId: p.learnerId } },
                create: {
                    homeworkId,
                    learnerId: p.learnerId,
                    note: 'Handed in on paper',
                    grade: p.grade ?? null,
                    feedback: p.feedback ?? null,
                },
                update: { grade: p.grade, feedback: p.feedback },
            })
        )
    );

    try {
        await notifyHomeworkMarked(homeworkId, markChanged);
    } catch (e) {
        console.error('homework notify', e);
    }

    return NextResponse.json(Array.isArray(body.marks) ? { saved: saved.length } : saved[0]);
}

/**
 * GET (staff): every learner in the class with their submission, if any, so
 * the teacher can see who has not handed in.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { id: homeworkId } = await params;
    const homework = await canViewHomework(auth, homeworkId);
    if (!homework) return new NextResponse('Not found', { status: 404 });

    const learnerSelect = { id: true, user: { select: { firstName: true, lastName: true } } } as const;
    const [submissions, classLearners] = await Promise.all([
        prisma.homeworkSubmission.findMany({
            where: { homeworkId },
            include: { learner: { select: learnerSelect } },
        }),
        homework.classId
            ? prisma.learnerProfile.findMany({
                  where: { classId: homework.classId, user: { schoolId: auth.schoolId!, isActive: true } },
                  select: learnerSelect,
              })
            : Promise.resolve([]),
    ]);

    const byLearner = new Map(submissions.map((s) => [s.learnerId, s]));
    const rows = [
        ...classLearners.map((l) => ({ learner: l, submission: byLearner.get(l.id) ?? null })),
        ...submissions
            .filter((s) => !classLearners.some((l) => l.id === s.learnerId))
            .map((s) => ({ learner: s.learner, submission: s })),
    ].map(({ learner, submission }) => ({
        learnerId: learner.id,
        firstName: learner.user.firstName,
        lastName: learner.user.lastName,
        submission: submission
            ? {
                  id: submission.id,
                  note: submission.note,
                  fileUrl: submission.fileUrl,
                  submittedAt: submission.submittedAt,
                  late: submission.submittedAt > homework.dueDate,
                  grade: submission.grade,
                  feedback: submission.feedback,
              }
            : null,
    }));

    rows.sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
    return NextResponse.json({
        homework: { id: homework.id, title: homework.title, dueDate: homework.dueDate },
        rows,
    });
}
