import { NextResponse } from 'next/server';
import { readJson, writeAuditLog } from '@/lib/api-auth';
import { bad, requireFinance } from '@/lib/fees-auth';
import { sendFeeReminders } from '@/lib/fees';

/** Send fee reminders to the parents of these learners: { learnerIds, note? }. Learners who owe nothing are skipped. */
export async function POST(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ learnerIds?: unknown; note?: string }>(req);
    if (body instanceof NextResponse) return body;
    if (!Array.isArray(body.learnerIds) || !body.learnerIds.length || body.learnerIds.some((id) => typeof id !== 'string')) {
        return bad('Choose the learners first');
    }
    if (body.learnerIds.length > 3000) return bad('At most 3000 learners at a time');

    const result = await sendFeeReminders(schoolId, body.learnerIds as string[], { kind: 'reminder', note: body.note?.slice(0, 500) });
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'SEND_FEE_REMINDERS', entity: 'FEE_INVOICE', entityId: 'bulk', details: result });
    return NextResponse.json(result);
}
