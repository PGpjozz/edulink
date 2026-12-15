import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJson, writeAuditLog } from '@/lib/api-auth';
import { bad, parseAmount, parseDay, requireFinance } from '@/lib/fees-auth';
import { nextReceiptNo } from '@/lib/fees';
import { PAYMENT_METHODS } from '@/lib/fees-math';

/** Record a payment a parent made: { learnerId, amount, method, paidAt (YYYY-MM-DD), reference?, note? }. */
export async function POST(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ learnerId?: string; amount?: unknown; method?: string; paidAt?: string; reference?: string; note?: string }>(req);
    if (body instanceof NextResponse) return body;

    const learner = body.learnerId
        ? await prisma.learnerProfile.findFirst({ where: { id: body.learnerId, user: { schoolId } }, select: { id: true, user: { select: { firstName: true, lastName: true } } } })
        : null;
    if (!learner) return bad('Learner not found', 404);
    const amount = parseAmount(body.amount);
    if (amount == null) return bad('Enter the amount paid');
    const method = (PAYMENT_METHODS as readonly string[]).includes(body.method ?? '') ? body.method! : null;
    if (!method) return bad('Choose how it was paid');
    const paidAt = parseDay(body.paidAt);
    if (!paidAt) return bad('Choose the date it was paid');
    if (paidAt.getTime() > Date.now() + 24 * 60 * 60 * 1000) return bad('The payment date cannot be in the future');

    const payment = await prisma.$transaction(async (tx) => {
        const receiptNo = await nextReceiptNo(tx, schoolId);
        return tx.payment.create({
            data: {
                schoolId,
                learnerId: learner.id,
                amount,
                method,
                paidAt,
                reference: body.reference?.trim().slice(0, 100) || null,
                note: body.note?.trim().slice(0, 300) || null,
                receiptNo,
                recordedById: auth.userId,
                status: 'COMPLETED',
            },
        });
    });

    await writeAuditLog({
        schoolId, userId: auth.userId, action: 'RECORD_PAYMENT', entity: 'PAYMENT', entityId: payment.id,
        details: { learner: `${learner.user.firstName} ${learner.user.lastName}`, amount, method, receiptNo: payment.receiptNo, reference: payment.reference },
    });
    return NextResponse.json(payment);
}

/** Reverse a payment recorded by mistake: { id, reason }. It stays on the statement, crossed out. */
export async function PATCH(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ id?: string; reason?: string }>(req);
    if (body instanceof NextResponse) return body;

    const payment = body.id
        ? await prisma.payment.findFirst({ where: { id: body.id, OR: [{ schoolId }, { invoice: { schoolId } }] } })
        : null;
    if (!payment) return bad('Payment not found', 404);
    if (payment.status !== 'COMPLETED') return bad('This payment is already reversed');
    const reason = body.reason?.trim();
    if (!reason) return bad('Say why the payment is reversed');

    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'REFUNDED', reversedReason: reason.slice(0, 300) } });
    await writeAuditLog({
        schoolId, userId: auth.userId, action: 'REVERSE_PAYMENT', entity: 'PAYMENT', entityId: payment.id,
        details: { amount: payment.amount, receiptNo: payment.receiptNo, reason },
    });
    return NextResponse.json({ ok: true });
}
