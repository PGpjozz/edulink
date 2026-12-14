import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson } from '@/lib/api-auth';
import { checkFileLink } from '@/lib/uploads';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { id: homeworkId } = await params;

    const homework = await prisma.homework.findFirst({
        where: { id: homeworkId, schoolId: auth.schoolId! },
    });
    if (!homework) return new NextResponse('Not found', { status: 404 });

    if (auth.role !== 'LEARNER') {
        return NextResponse.json({ error: 'Only learners can submit' }, { status: 403 });
    }

    const learner = await prisma.learnerProfile.findUnique({
        where: { userId: auth.userId },
        select: { id: true },
    });
    if (!learner) return NextResponse.json({ error: 'Learner profile not found' }, { status: 400 });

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

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { id: homeworkId } = await params;
    const body = await readJson<{ learnerId?: string; grade?: number; feedback?: string }>(req);
    if (body instanceof NextResponse) return body;

    if (!body.learnerId) return NextResponse.json({ error: 'learnerId required' }, { status: 400 });

    const homework = await prisma.homework.findFirst({
        where: { id: homeworkId, schoolId: auth.schoolId! },
    });
    if (!homework) return new NextResponse('Not found', { status: 404 });

    if (!['SCHOOL_OWNER', 'PRINCIPAL', 'SCHOOL_ADMIN', 'HOD', 'TEACHER'].includes(auth.role)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const updated = await prisma.homeworkSubmission.update({
        where: { homeworkId_learnerId: { homeworkId, learnerId: body.learnerId } },
        data: {
            grade: body.grade ?? undefined,
            feedback: body.feedback ?? undefined,
        },
    });

    return NextResponse.json(updated);
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { id: homeworkId } = await params;

    const submissions = await prisma.homeworkSubmission.findMany({
        where: { homeworkId, homework: { schoolId: auth.schoolId! } },
        include: {
            learner: { include: { user: { select: { firstName: true, lastName: true } } } },
        },
    });

    return NextResponse.json(submissions);
}
