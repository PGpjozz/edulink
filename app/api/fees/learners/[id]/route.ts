import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJson, writeAuditLog } from '@/lib/api-auth';
import { bad, requireFinance } from '@/lib/fees-auth';
import { feeStatement } from '@/lib/fees';

/** One learner's fee statement. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const { id } = await params;
    const statement = await feeStatement(auth.schoolId!, id);
    if (!statement) return bad('Learner not found', 404);
    return NextResponse.json(statement);
}

/** Set a learner's fee discount: { discountPercent: 0-100, discountReason }. Applies to invoices made from now on. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const { id } = await params;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ discountPercent?: number; discountReason?: string }>(req);
    if (body instanceof NextResponse) return body;

    const learner = await prisma.learnerProfile.findFirst({ where: { id, user: { schoolId } }, select: { id: true, feeDiscountPercent: true } });
    if (!learner) return bad('Learner not found', 404);
    const pct = Number(body.discountPercent);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return bad('The discount must be between 0% and 100%');
    const reason = body.discountReason?.trim().slice(0, 200) || null;
    if (pct > 0 && !reason) return bad('Give a reason for the discount, like "Sibling discount" or "Fee exemption"');

    await prisma.learnerProfile.update({ where: { id }, data: { feeDiscountPercent: Math.round(pct * 100) / 100, feeDiscountReason: pct > 0 ? reason : null } });
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'SET_FEE_DISCOUNT', entity: 'LEARNER', entityId: id, details: { from: learner.feeDiscountPercent, to: pct, reason } });
    return NextResponse.json({ ok: true });
}
