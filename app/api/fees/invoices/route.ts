import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJson, writeAuditLog } from '@/lib/api-auth';
import { bad, parseAmount, parseDay, requireFinance } from '@/lib/fees-auth';
import { sendWhatsAppAlert } from '@/lib/whatsapp/service';

/** Add a once-off charge to a learner: { learnerId, title, amount, dueDate, note? } (a trip, a lost book). */
export async function POST(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ learnerId?: string; title?: string; amount?: unknown; dueDate?: string; note?: string }>(req);
    if (body instanceof NextResponse) return body;

    const learner = body.learnerId ? await prisma.learnerProfile.findFirst({ where: { id: body.learnerId, user: { schoolId } }, select: { id: true, parentIds: true, user: { select: { firstName: true } } } }) : null;
    if (!learner) return bad('Learner not found', 404);
    const title = body.title?.trim();
    if (!title || title.length > 120) return bad('Say what the charge is for');
    const amount = parseAmount(body.amount);
    if (amount == null) return bad('Enter an amount above R0');
    const dueDate = parseDay(body.dueDate);
    if (!dueDate) return bad('Choose the due date');

    const invoice = await prisma.feeInvoice.create({
        data: { schoolId, learnerId: learner.id, title, amount, dueDate, status: 'PENDING', note: body.note?.trim().slice(0, 300) || null, createdById: auth.userId },
    });
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'ADD_FEE_CHARGE', entity: 'FEE_INVOICE', entityId: invoice.id, details: { learnerId: learner.id, title, amount } });
    // Only when the school switched on WhatsApp fee alerts and has an approved fees template.
    await sendWhatsAppAlert({
        schoolId,
        parentIds: learner.parentIds,
        kind: 'fees',
        heading: `${title} for ${learner.user.firstName}`,
        details: `R${amount.toFixed(2)} is due by ${dueDate.toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}. You can view the statement in BrightCampus.`,
    });
    return NextResponse.json(invoice);
}

/** Cancel an invoice made by mistake: { id, reason }. It stays on the statement, crossed out. */
export async function PATCH(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ id?: string; reason?: string }>(req);
    if (body instanceof NextResponse) return body;

    const invoice = body.id ? await prisma.feeInvoice.findFirst({ where: { id: body.id, schoolId } }) : null;
    if (!invoice) return bad('Invoice not found', 404);
    if (invoice.status === 'VOID') return bad('This invoice is already cancelled');
    const reason = body.reason?.trim();
    if (!reason) return bad('Say why the invoice is cancelled');

    await prisma.feeInvoice.update({ where: { id: invoice.id }, data: { status: 'VOID', voidReason: reason.slice(0, 300) } });
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'VOID_FEE_INVOICE', entity: 'FEE_INVOICE', entityId: invoice.id, details: { title: invoice.title, amount: invoice.amount, reason } });
    return NextResponse.json({ ok: true });
}
