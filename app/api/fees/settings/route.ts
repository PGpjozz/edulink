import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJson, writeAuditLog } from '@/lib/api-auth';
import { requireFinance } from '@/lib/fees-auth';

/** Banking details and the note shown to parents on statements. */
export async function PATCH(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ bankDetails?: string; feeNote?: string }>(req);
    if (body instanceof NextResponse) return body;

    const data: { bankDetails?: string | null; feeNote?: string | null } = {};
    if (body.bankDetails !== undefined) data.bankDetails = body.bankDetails.trim().slice(0, 600) || null;
    if (body.feeNote !== undefined) data.feeNote = body.feeNote.trim().slice(0, 400) || null;
    await prisma.school.update({ where: { id: schoolId }, data });
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'UPDATE_FEE_SETTINGS', entity: 'SCHOOL', entityId: schoolId, details: data });
    return NextResponse.json({ ok: true });
}
