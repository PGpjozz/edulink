import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { isStaffRole } from '@/lib/permissions';
import { lendableLearners } from '@/lib/asset-loans';

/** GET: who this staff member may lend to, and the items the school already has, for the Lend form. */
export async function GET() {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const schoolId = auth.schoolId as string;

    const allowed = await lendableLearners(auth);
    const [learners, items] = await Promise.all([
        prisma.learnerProfile.findMany({
            where: { user: { schoolId, isActive: true, deletedAt: null }, ...(allowed ? { id: { in: allowed } } : {}) },
            select: { id: true, user: { select: { firstName: true, lastName: true } }, class: { select: { id: true, name: true, grade: true } } },
            orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
        }),
        prisma.asset.groupBy({ by: ['name', 'category'], where: { schoolId }, _max: { replacementPrice: true }, orderBy: { name: 'asc' } }),
    ]);

    return NextResponse.json({
        learners: learners.map((l) => ({ id: l.id, name: `${l.user.firstName} ${l.user.lastName}`, class: l.class })),
        items: items.map((i) => ({ name: i.name, category: i.category, price: i._max.replacementPrice ?? 0 })),
    });
}
