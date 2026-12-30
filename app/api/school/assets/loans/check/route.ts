import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson } from '@/lib/api-auth';
import { canManageUsers, hasPermission } from '@/lib/permissions';
import { groupBy, listItems } from '@/lib/asset-loan-rules';

const MAX_LEARNERS = 5000;

/** POST { learnerIds }: what these learners still have from the school, asked before they are marked as leaving. Accepts profile or user ids. */
export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageUsers(auth) && !hasPermission(auth, 'MANAGE_ASSETS')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const body = await readJson<{ learnerIds?: unknown }>(req);
    if (body instanceof NextResponse) return body;
    if (!Array.isArray(body.learnerIds) || body.learnerIds.length > MAX_LEARNERS || body.learnerIds.some((id) => typeof id !== 'string')) {
        return NextResponse.json({ error: 'Choose the learners first' }, { status: 400 });
    }
    const ids = body.learnerIds as string[];

    const loans = await prisma.assetLoan.findMany({
        where: { schoolId: auth.schoolId as string, status: 'OUT', learner: { OR: [{ id: { in: ids } }, { userId: { in: ids } }] } },
        select: { learnerId: true, asset: { select: { name: true, identifier: true } }, learner: { select: { user: { select: { firstName: true, lastName: true } } } } },
        orderBy: { learner: { user: { lastName: 'asc' } } },
    });
    const learners = [...groupBy(loans, (l) => l.learnerId).values()].map((mine) => ({
        name: `${mine[0].learner.user.firstName} ${mine[0].learner.user.lastName}`,
        items: listItems(mine.map((l) => l.asset)),
    }));
    return NextResponse.json({ items: loans.length, learners });
}
