import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { learnerOverview } from '@/lib/learner-overview';

/** Every learner in the school, with attendance, marks, behaviour and fees, for the Learners page. */
export async function GET() {
    const auth = await requireAuth({ schoolAdmin: true, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const rows = await learnerOverview(auth.schoolId as string);
        return NextResponse.json(rows);
    } catch (error) {
        console.error('Error building learner overview:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

const MAX_BATCH = 2000;

/** Changes several learners at once: move them to a class, or switch their accounts on or off. */
export async function PATCH(req: Request) {
    const auth = await requireAuth({ schoolAdmin: true, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;

    try {
        const body = await readJson<{ learnerIds?: unknown; action?: string; classId?: string | null }>(req);
        if (body instanceof NextResponse) return body;
        const { action, classId } = body;

        if (!Array.isArray(body.learnerIds) || body.learnerIds.some((id) => typeof id !== 'string')) {
            return new NextResponse('Choose the learners first', { status: 400 });
        }
        const ids = [...new Set(body.learnerIds as string[])];
        if (ids.length === 0) return new NextResponse('Choose the learners first', { status: 400 });
        if (ids.length > MAX_BATCH) return new NextResponse(`At most ${MAX_BATCH} learners at a time`, { status: 400 });

        const learners = await prisma.learnerProfile.findMany({
            where: { id: { in: ids }, user: { schoolId, deletedAt: null } },
            select: { id: true, userId: true },
        });
        if (learners.length !== ids.length) return new NextResponse('Some learners were not found', { status: 400 });

        if (action === 'move') {
            let target: { id: string; grade: string; name: string } | null = null;
            if (classId) {
                target = await prisma.class.findFirst({
                    where: { id: classId, schoolId },
                    select: { id: true, grade: true, name: true },
                });
                if (!target) return new NextResponse('Class not found', { status: 400 });
            }
            await prisma.learnerProfile.updateMany({
                where: { id: { in: ids } },
                data: target ? { classId: target.id, grade: target.grade } : { classId: null },
            });
            await writeAuditLog({
                schoolId,
                userId: auth.userId,
                action: 'MOVE_LEARNERS',
                entity: 'LEARNER',
                entityId: 'bulk',
                details: { count: ids.length, classId: target?.id ?? null, className: target?.name ?? null, learnerIds: ids },
            });
            return NextResponse.json({ updated: ids.length });
        }

        if (action === 'activate' || action === 'deactivate') {
            await prisma.user.updateMany({
                where: { id: { in: learners.map((l) => l.userId) }, schoolId, role: 'LEARNER' },
                data: { isActive: action === 'activate' },
            });
            await writeAuditLog({
                schoolId,
                userId: auth.userId,
                action: action === 'activate' ? 'ACTIVATE_LEARNERS' : 'DEACTIVATE_LEARNERS',
                entity: 'LEARNER',
                entityId: 'bulk',
                details: { count: ids.length, learnerIds: ids },
            });
            return NextResponse.json({ updated: ids.length });
        }

        return new NextResponse('Unknown action', { status: 400 });
    } catch (error) {
        console.error('Error updating learners:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
