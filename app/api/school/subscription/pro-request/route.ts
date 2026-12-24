import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, writeAuditLog } from '@/lib/api-auth';
import { SCHOOL_ADMIN_ROLES } from '@/lib/permissions';
import { isAiConfigured } from '@/lib/env';
import { getLearnerCount } from '@/lib/provider-billing';
import { proMonthlyFee, PRO_PRICE_PER_LEARNER } from '@/lib/provider-pricing';
import { createNotifications } from '@/lib/notifications';

/** POST: the school asks for Pro. BrightCampus turns it on; nothing is charged by asking. */
export async function POST() {
    const auth = await requireAuth({ roles: [...SCHOOL_ADMIN_ROLES], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;
    if (!isAiConfigured()) return NextResponse.json({ error: 'Pro is not available yet' }, { status: 503 });

    try {
        // Only the first request counts, so pressing twice does not notify twice.
        const { count } = await prisma.school.updateMany({
            where: { id: schoolId, proSince: null, proRequestedAt: null },
            data: { proRequestedAt: new Date() },
        });
        if (count === 0) return NextResponse.json({ ok: true });

        const [school, learnerCount, providers] = await Promise.all([
            prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true } }),
            getLearnerCount(schoolId),
            prisma.user.findMany({ where: { role: 'PROVIDER', isActive: true }, select: { id: true } }),
        ]);
        await writeAuditLog({
            schoolId,
            userId: auth.userId,
            action: 'REQUEST_PRO',
            entity: 'SCHOOL',
            entityId: schoolId,
            details: { learnerCount, pricePerLearner: PRO_PRICE_PER_LEARNER, monthlyFee: proMonthlyFee(learnerCount) },
        });
        try {
            await createNotifications(
                providers.map((p) => ({
                    userId: p.id,
                    title: 'A school wants Pro',
                    message: `${school.name} (${learnerCount} learners) asked for the Pro subscription.`,
                    type: 'SYSTEM' as const,
                    link: '/dashboard/provider/schools',
                }))
            );
        } catch (error) {
            console.error('Pro request notify', error);
        }
        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error('Pro request error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
