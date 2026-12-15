import { NextResponse } from 'next/server';
import { readJson, writeAuditLog } from '@/lib/api-auth';
import { bad, parseDay, requireFinance } from '@/lib/fees-auth';
import { billingRun, sendFeeReminders } from '@/lib/fees';
import { isFrequency } from '@/lib/fees-math';

/**
 * Bills fees for one period: { year, frequency, part (month 1-12 or term 1-4), dueDate, grades?, dryRun, notify }.
 * dryRun shows what would be billed without creating anything.
 */
export async function POST(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ year?: number; frequency?: string; part?: number | null; dueDate?: string; grades?: string[]; dryRun?: boolean; notify?: boolean }>(req);
    if (body instanceof NextResponse) return body;

    const year = Number(body.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2200) return bad('Choose the year');
    if (!isFrequency(body.frequency)) return bad('Choose what to bill');
    const part = body.frequency === 'MONTHLY' || body.frequency === 'TERM' ? Number(body.part) : null;
    if (body.frequency === 'MONTHLY' && !(Number.isInteger(part) && part! >= 1 && part! <= 12)) return bad('Choose the month');
    if (body.frequency === 'TERM' && !(Number.isInteger(part) && part! >= 1 && part! <= 4)) return bad('Choose the term');
    const dueDate = parseDay(body.dueDate);
    if (!dueDate) return bad('Choose the due date');

    const request = { year, frequency: body.frequency, part, dueDate, grades: Array.isArray(body.grades) ? body.grades.map(String) : undefined };
    const result = await billingRun(schoolId, request, { create: !body.dryRun, userId: auth.userId });
    const { created, ...summary } = result;
    if (body.dryRun) return NextResponse.json(summary);

    let notified: Awaited<ReturnType<typeof sendFeeReminders>> | null = null;
    if (body.notify && created.length) {
        const amounts = new Map<string, number>();
        for (const c of created) amounts.set(c.learnerId, (amounts.get(c.learnerId) ?? 0) + c.amount);
        notified = await sendFeeReminders(schoolId, [...amounts.keys()], { kind: 'new-invoices', newAmounts: amounts }).catch((e) => {
            console.error('Fee notifications failed', e);
            return null;
        });
    }
    await writeAuditLog({
        schoolId, userId: auth.userId, action: 'BILL_FEES', entity: 'FEE_INVOICE', entityId: summary.period,
        details: { period: summary.period, invoices: summary.invoices, total: summary.total, notifiedParents: notified?.parents ?? 0 },
    });
    return NextResponse.json({ ...summary, notified });
}
