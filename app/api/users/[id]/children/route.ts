import { NextResponse } from 'next/server';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canManageUsers } from '@/lib/permissions';
import { linkParentToLearners, ParentLinkError } from '@/lib/parent-links';

/** Replace the list of children linked to a parent. Body: { learnerProfileIds: string[] } */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageUsers(auth)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;
    const body = await readJson<{ learnerProfileIds?: string[] }>(req);
    if (body instanceof NextResponse) return body;
    if (!Array.isArray(body.learnerProfileIds)) {
        return NextResponse.json({ error: 'learnerProfileIds must be a list' }, { status: 400 });
    }

    try {
        const learnerIds = await linkParentToLearners(auth.schoolId!, id, body.learnerProfileIds, 'set');
        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'SET_PARENT_CHILDREN',
            entity: 'USER',
            entityId: id,
            details: { learnerProfileIds: learnerIds },
        });
        return NextResponse.json({ learnerProfileIds: learnerIds });
    } catch (error) {
        if (error instanceof ParentLinkError) {
            return NextResponse.json({ error: error.message }, { status: 400 });
        }
        console.error('Error linking parent to children:', error);
        return NextResponse.json({ error: 'Could not update linked children' }, { status: 500 });
    }
}
