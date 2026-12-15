import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog, type AuthContext } from '@/lib/api-auth';
import { checkFileLink } from '@/lib/uploads';
import { canEditHomework } from '@/lib/homework';
import { notifyHomeworkDueChanged } from '@/lib/homework-notify';

async function loadOwned(auth: AuthContext, id: string) {
    const homework = await prisma.homework.findFirst({ where: { id, schoolId: auth.schoolId! } });
    if (!homework) return new NextResponse('Not found', { status: 404 });
    if (!canEditHomework(auth, homework)) {
        return NextResponse.json({ error: 'Only the teacher who set this homework can change it' }, { status: 403 });
    }
    return homework;
}

/** PATCH: change the title, instructions, due date or attachment. The class and subject stay as they are. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const { id } = await params;

    const homework = await loadOwned(auth, id);
    if (homework instanceof NextResponse) return homework;

    const body = await readJson<{ title?: string; description?: string | null; dueDate?: string; fileUrl?: string | null }>(req);
    if (body instanceof NextResponse) return body;

    const data: { title?: string; description?: string | null; dueDate?: Date; fileUrl?: string | null } = {};
    if (body.title !== undefined) {
        const title = body.title.trim().slice(0, 200);
        if (!title) return NextResponse.json({ error: 'Title required' }, { status: 400 });
        data.title = title;
    }
    if (body.description !== undefined) data.description = body.description?.trim().slice(0, 5000) || null;
    if (body.dueDate !== undefined) {
        const due = new Date(body.dueDate);
        if (Number.isNaN(due.getTime())) return NextResponse.json({ error: 'Invalid due date' }, { status: 400 });
        data.dueDate = due;
    }
    if (body.fileUrl !== undefined) {
        if (body.fileUrl?.trim()) {
            const link = checkFileLink(body.fileUrl, auth.schoolId!);
            if (!link.ok) return NextResponse.json({ error: link.error }, { status: 400 });
            data.fileUrl = link.url;
        } else {
            data.fileUrl = null;
        }
    }

    const dueMoved = data.dueDate !== undefined && data.dueDate.getTime() !== homework.dueDate.getTime();
    // A new due date gets a new reminder.
    const updated = await prisma.homework.update({ where: { id }, data: dueMoved ? { ...data, reminderSentAt: null } : data });
    if (dueMoved) {
        try {
            await notifyHomeworkDueChanged(id);
        } catch (e) {
            console.error('homework notify', e);
        }
    }
    await writeAuditLog({
        schoolId: auth.schoolId,
        userId: auth.userId,
        action: 'UPDATE_HOMEWORK',
        entity: 'HOMEWORK',
        entityId: id,
        details: { title: updated.title },
    });
    return NextResponse.json(updated);
}

/** DELETE: remove a homework and its submissions. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const { id } = await params;

    const homework = await loadOwned(auth, id);
    if (homework instanceof NextResponse) return homework;

    await prisma.homework.delete({ where: { id } });
    await writeAuditLog({
        schoolId: auth.schoolId,
        userId: auth.userId,
        action: 'DELETE_HOMEWORK',
        entity: 'HOMEWORK',
        entityId: id,
        details: { title: homework.title },
    });
    return NextResponse.json({ ok: true });
}
