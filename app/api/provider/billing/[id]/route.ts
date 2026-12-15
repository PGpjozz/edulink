import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { markSchoolPaid } from '@/lib/provider-billing';

/**
 * PATCH (provider): { action: 'paid', reference? } records a payment made
 * outside the app (EFT, cash); { action: 'cancel', reason? } cancels an
 * invoice that should not be paid. Either stops the 30-day automatic suspension.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: ['PROVIDER'] });
    if (auth instanceof NextResponse) return auth;
    const { id } = await params;

    const body = await readJson<{ action?: string; reference?: string; reason?: string }>(req);
    if (body instanceof NextResponse) return body;

    const bill = await prisma.billing.findUnique({ where: { id }, include: { school: { select: { id: true, name: true } } } });
    if (!bill) return new NextResponse('Not found', { status: 404 });
    if (bill.status !== 'PAST_DUE') {
        return NextResponse.json({ error: 'Only unpaid invoices can be changed' }, { status: 400 });
    }

    const note = (body.reference ?? body.reason ?? '').toString().trim().slice(0, 200) || null;

    if (body.action === 'paid') {
        await prisma.billing.update({ where: { id }, data: { status: 'ACTIVE' } });
        // Reactivate the school only when nothing else is still unpaid.
        const stillDue = await prisma.billing.count({ where: { schoolId: bill.schoolId, status: 'PAST_DUE' } });
        if (stillDue === 0) await markSchoolPaid(bill.schoolId, bill.periodEnd);
        await writeAuditLog({
            schoolId: bill.schoolId,
            userId: auth.userId,
            action: 'RECORD_PAYMENT',
            entity: 'BILLING',
            entityId: id,
            details: { school: bill.school.name, amount: bill.totalAmount, reference: note },
        });
        return NextResponse.json({ ok: true, status: 'ACTIVE' });
    }

    if (body.action === 'cancel') {
        await prisma.billing.update({ where: { id }, data: { status: 'CANCELLED' } });
        await writeAuditLog({
            schoolId: bill.schoolId,
            userId: auth.userId,
            action: 'CANCEL_INVOICE',
            entity: 'BILLING',
            entityId: id,
            details: { school: bill.school.name, amount: bill.totalAmount, reason: note },
        });
        return NextResponse.json({ ok: true, status: 'CANCELLED' });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
