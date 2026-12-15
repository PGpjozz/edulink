import { NextResponse } from 'next/server';
import { checkFileLink } from '@/lib/uploads';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canManageHomework } from '@/lib/permissions';
import { teachingPairs, pairKey, staffHomeworkWhere, canEditHomework } from '@/lib/homework';
import type { Prisma } from '@prisma/client';
import { notifyHomeworkSet } from '@/lib/homework-notify';

export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const classId = searchParams.get('classId');
    const learnerId = searchParams.get('learnerId');

    try {
        if (auth.role === 'LEARNER') {
            const learner = await prisma.learnerProfile.findUnique({
                where: { userId: auth.userId },
                select: { id: true, classId: true, grade: true },
            });
            if (!learner) return NextResponse.json([]);

            const items = await prisma.homework.findMany({
                where: {
                    schoolId: auth.schoolId!,
                    OR: [
                        { classId: learner.classId },
                        { classId: null },
                    ],
                },
                include: {
                    subject: { select: { name: true } },
                    class: { select: { name: true } },
                    teacher: { select: { firstName: true, lastName: true } },
                    submissions: { where: { learnerId: learner.id }, take: 1 },
                },
                orderBy: { dueDate: 'asc' },
            });
            return NextResponse.json(items);
        }

        if (auth.role === 'PARENT') {
            const parent = await prisma.parentProfile.findUnique({
                where: { userId: auth.userId },
                select: { learnerIds: true },
            });
            const targetLearnerId = learnerId && parent?.learnerIds.includes(learnerId) ? learnerId : parent?.learnerIds[0];
            if (!targetLearnerId) return NextResponse.json([]);

            const learner = await prisma.learnerProfile.findUnique({
                where: { id: targetLearnerId },
                select: { id: true, classId: true, grade: true },
            });
            if (!learner) return NextResponse.json([]);

            const items = await prisma.homework.findMany({
                where: {
                    schoolId: auth.schoolId!,
                    OR: [{ classId: learner.classId }, { classId: null }],
                },
                include: {
                    subject: { select: { name: true } },
                    submissions: { where: { learnerId: learner.id }, take: 1 },
                },
                orderBy: { dueDate: 'desc' },
            });
            return NextResponse.json(items);
        }

        const where = await staffHomeworkWhere(auth);
        const subjectId = searchParams.get('subjectId');
        const filters: Prisma.HomeworkWhereInput[] = [where];
        if (classId) filters.push({ classId });
        if (subjectId) filters.push({ subjectId });

        const rows = await prisma.homework.findMany({
            where: { AND: filters },
            include: {
                subject: { select: { name: true } },
                class: { select: { name: true, grade: true, _count: { select: { learners: true } } } },
                teacher: { select: { firstName: true, lastName: true } },
                submissions: { select: { grade: true } },
            },
            orderBy: { dueDate: 'asc' },
        });

        const items = rows.map(({ submissions, ...h }) => ({
            ...h,
            _count: { submissions: submissions.length },
            ungraded: submissions.filter((x) => x.grade == null).length,
            classSize: h.class?._count.learners ?? null,
            canEdit: canEditHomework(auth, h),
        }));

        return NextResponse.json(items);
    } catch (e) {
        console.error(e);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    if (!canManageHomework(auth)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await readJson<{
        title?: string;
        description?: string;
        dueDate?: string;
        subjectId?: string;
        classId?: string;
        classIds?: string[];
        fileUrl?: string;
    }>(req);
    if (body instanceof NextResponse) return body;

    const title = body.title?.trim().slice(0, 200);
    const due = body.dueDate ? new Date(body.dueDate) : null;
    if (!title || !due || Number.isNaN(due.getTime())) {
        return NextResponse.json({ error: 'Title and due date required' }, { status: 400 });
    }
    const classIds = [...new Set([...(Array.isArray(body.classIds) ? body.classIds : []), ...(body.classId ? [body.classId] : [])])]
        .filter((x): x is string => typeof x === 'string' && x.length > 0);
    if (!body.subjectId || classIds.length === 0) {
        return NextResponse.json({ error: 'Choose the subject and at least one class' }, { status: 400 });
    }

    // Teachers set homework only for the classes and subjects they teach.
    const pairs = new Set((await teachingPairs(auth)).map((p) => pairKey(p.classId, p.subjectId)));
    const notYours = classIds.filter((c) => !pairs.has(pairKey(c, body.subjectId!)));
    if (notYours.length) {
        return NextResponse.json(
            { error: 'You can only set homework for classes and subjects you teach' },
            { status: 403 }
        );
    }

    let fileUrl: string | null = null;
    if (body.fileUrl?.trim()) {
        const link = checkFileLink(body.fileUrl, auth.schoolId!);
        if (!link.ok) return NextResponse.json({ error: link.error }, { status: 400 });
        fileUrl = link.url;
    }

    const created = await prisma.$transaction(
        classIds.map((cid) =>
            prisma.homework.create({
                data: {
                    schoolId: auth.schoolId!,
                    teacherId: auth.userId,
                    title,
                    description: body.description?.trim().slice(0, 5000) || null,
                    dueDate: due,
                    subjectId: body.subjectId!,
                    classId: cid,
                    fileUrl,
                },
            })
        )
    );
    const item = created[0];

    await writeAuditLog({
        schoolId: auth.schoolId,
        userId: auth.userId,
        action: 'CREATE_HOMEWORK',
        entity: 'HOMEWORK',
        entityId: item.id,
        details: { title: item.title, classes: created.length, ids: created.map((c) => c.id) },
    });

    // Tell learners and parents. A failed notice must not undo the homework.
    try {
        for (const c of created) await notifyHomeworkSet(c.id);
    } catch (e) {
        console.error('homework notify', e);
    }

    return NextResponse.json({ created: created.length, items: created });
}
